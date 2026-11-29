import type { AnyGatewayEvent, MethodName, ParamsOf, ResultOf } from './protocol'

export interface SocketLike {
  readonly readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: ((ev: { code: number; reason: string }) => void) | null
  onerror: ((ev: unknown) => void) | null
}

export type ClientStatus = 'connecting' | 'ready' | 'reconnecting' | 'incompatible' | 'closed'
export interface ReadyInfo { replayEpoch: string; previousReplayEpoch: string | null; reconnected: boolean }
export interface ClientOptions {
  url: string
  version: string
  createSocket?: (url: string) => SocketLike
  requestTimeoutMs?: number
  heartbeatIntervalMs?: number
  heartbeatDeadlineMs?: number
  random?: () => number
}

export class RpcError extends Error {
  readonly method: string
  readonly code: number
  readonly reason: string | null
  readonly fields: string[]
  readonly data: unknown

  constructor(method: string, code: number, message: string, data: unknown) {
    super(message)
    this.name = 'RpcError'
    this.method = method
    this.code = code
    this.data = data
    const details = isRecord(data) ? data : {}
    this.reason = typeof details.reason === 'string' ? details.reason : null
    this.fields = Array.isArray(details.fields) ? details.fields.filter((field): field is string => typeof field === 'string') : []
  }
}

export class DisconnectedError extends Error {
  constructor() {
    super('Gateway is disconnected')
    this.name = 'DisconnectedError'
  }
}

export class TimeoutError extends Error {
  readonly method: string

  constructor(method: string) {
    super(`Gateway request timed out: ${method}`)
    this.name = 'TimeoutError'
    this.method = method
  }
}

export function backoffDelay(attempt: number, random: () => number): number {
  return Math.round(Math.min(10_000, 500 * 2 ** attempt) * (0.8 + 0.4 * random()))
}

export function isFenceConflict(err: unknown): boolean {
  return err instanceof RpcError && ['revision_conflict', 'stale_generation', 'stale_epoch'].includes(err.reason ?? '')
}

export interface GatewayClientLike {
  readonly status: ClientStatus
  request<M extends MethodName>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>>
  onEvent(handler: (ev: AnyGatewayEvent) => void): () => void
  onStatus(handler: (status: ClientStatus) => void): () => void
  onReady(handler: (info: ReadyInfo) => void): () => void
}

interface PendingRequest {
  method: string
  resolve: (result: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class GatewayClient implements GatewayClientLike {
  private readonly createSocket: (url: string) => SocketLike
  private readonly requestTimeoutMs: number
  private readonly heartbeatIntervalMs: number
  private readonly heartbeatDeadlineMs: number
  private readonly random: () => number
  private socket: SocketLike | null = null
  private clientStatus: ClientStatus = 'closed'
  private replayEpochValue: string | null = null
  private nextRequestId = 1
  private attempts = 0
  private hasBeenReady = false
  private stopped = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private deadlineTimer: ReturnType<typeof setTimeout> | null = null
  private readonly pending = new Map<number, PendingRequest>()
  private readonly eventHandlers = new Set<(ev: AnyGatewayEvent) => void>()
  private readonly statusHandlers = new Set<(status: ClientStatus) => void>()
  private readonly readyHandlers = new Set<(info: ReadyInfo) => void>()

  constructor(private readonly opts: ClientOptions) {
    this.createSocket = opts.createSocket ?? (url => new WebSocket(url) as unknown as SocketLike)
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 30_000
    this.heartbeatIntervalMs = opts.heartbeatIntervalMs ?? 15_000
    this.heartbeatDeadlineMs = opts.heartbeatDeadlineMs ?? 45_000
    this.random = opts.random ?? Math.random
  }

  get status(): ClientStatus { return this.clientStatus }
  get replayEpoch(): string | null { return this.replayEpochValue }

  connect(): void {
    if (this.clientStatus === 'connecting' || this.clientStatus === 'ready' || this.clientStatus === 'reconnecting') return
    this.stopped = false
    this.dial()
  }

  close(): void {
    this.stopped = true
    this.clearTimers()
    this.rejectPending(new DisconnectedError())
    this.setStatus('closed')
    this.socket?.close(1000, 'client closed')
    this.socket = null
  }

  request<M extends MethodName>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>> {
    if (this.clientStatus !== 'ready' || this.socket?.readyState !== 1) return Promise.reject(new DisconnectedError())
    const id = this.nextRequestId++
    return new Promise<ResultOf<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new TimeoutError(method))
      }, this.requestTimeoutMs)
      this.pending.set(id, { method, resolve: result => resolve(result as ResultOf<M>), reject, timer })
      this.socket?.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    })
  }

  onEvent(handler: (ev: AnyGatewayEvent) => void): () => void {
    this.eventHandlers.add(handler)
    return () => this.eventHandlers.delete(handler)
  }

  onStatus(handler: (status: ClientStatus) => void): () => void {
    this.statusHandlers.add(handler)
    return () => this.statusHandlers.delete(handler)
  }

  onReady(handler: (info: ReadyInfo) => void): () => void {
    this.readyHandlers.add(handler)
    return () => this.readyHandlers.delete(handler)
  }

  private dial(): void {
    this.setStatus(this.hasBeenReady ? 'reconnecting' : 'connecting')
    const socket = this.createSocket(this.opts.url)
    this.socket = socket
    socket.onopen = () => undefined
    socket.onmessage = message => this.handleMessage(socket, message.data)
    socket.onerror = () => undefined
    socket.onclose = () => this.handleClose(socket)
  }

  private handleMessage(socket: SocketLike, raw: unknown): void {
    if (socket !== this.socket) return
    this.resetDeadline()
    const frame = parseFrame(raw)
    if (frame === null) return
    if ('id' in frame && typeof frame.method === 'string') {
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'hermes-ui does not answer server requests' } }))
      return
    }
    if (typeof frame.id === 'number' && ('result' in frame || 'error' in frame)) {
      this.resolveReply(frame.id, frame)
      return
    }
    if (frame.method !== 'event' || !isRecord(frame.params) || typeof frame.params.type !== 'string') return
    const event = frame.params as unknown as AnyGatewayEvent
    if (event.type === 'gateway.ready') {
      this.handleReady(socket, event)
      return
    }
    for (const handler of this.eventHandlers) handler(event)
  }

  private handleReady(socket: SocketLike, event: AnyGatewayEvent): void {
    if (this.clientStatus === 'ready' || !isRecord(event.payload)) return
    const authority = event.payload.session_authority
    if (authority !== true) {
      this.setStatus('incompatible')
      socket.close(4003, 'session authority unavailable')
      return
    }
    const epoch = typeof event.payload.replay_epoch === 'string' ? event.payload.replay_epoch : ''
    const previousReplayEpoch = this.replayEpochValue
    this.replayEpochValue = epoch
    this.sendCapabilityAnnouncement(socket)
    const reconnected = this.hasBeenReady
    this.hasBeenReady = true
    this.attempts = 0
    this.setStatus('ready')
    if (event.payload.heartbeat === true) this.startHeartbeat()
    for (const handler of this.readyHandlers) handler({ replayEpoch: epoch, previousReplayEpoch, reconnected })
  }

  private sendCapabilityAnnouncement(socket: SocketLike): void {
    const id = this.nextRequestId++
    socket.send(JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'client.capabilities',
      params: { client: { name: 'hermes-ui', version: this.opts.version, kind: 'gui' } },
    }))
  }

  private resolveReply(id: number, frame: Record<string, unknown>): void {
    const pending = this.pending.get(id)
    if (pending === undefined) return
    this.pending.delete(id)
    clearTimeout(pending.timer)
    if (isRecord(frame.error)) {
      const code = typeof frame.error.code === 'number' ? frame.error.code : -32000
      const message = typeof frame.error.message === 'string' ? frame.error.message : 'Gateway request failed'
      pending.reject(new RpcError(pending.method, code, message, frame.error.data))
      return
    }
    pending.resolve(frame.result)
  }

  private handleClose(socket: SocketLike): void {
    if (socket !== this.socket) return
    this.socket = null
    this.clearHeartbeat()
    this.rejectPending(new DisconnectedError())
    if (this.stopped || this.clientStatus === 'incompatible' || this.clientStatus === 'closed') return
    this.setStatus('reconnecting')
    const delay = backoffDelay(this.attempts++, this.random)
    this.reconnectTimer = setTimeout(() => this.dial(), delay)
  }

  private startHeartbeat(): void {
    this.clearHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      void this.request('gateway.ping', {}).catch(() => undefined)
    }, this.heartbeatIntervalMs)
    this.resetDeadline()
  }

  private resetDeadline(): void {
    if (this.heartbeatTimer === null) return
    if (this.deadlineTimer !== null) clearTimeout(this.deadlineTimer)
    this.deadlineTimer = setTimeout(() => {
      const socket = this.socket
      if (socket === null) return
      socket.close(4000, 'heartbeat timeout')
      this.handleClose(socket)
    }, this.heartbeatDeadlineMs)
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer)
    if (this.deadlineTimer !== null) clearTimeout(this.deadlineTimer)
    this.heartbeatTimer = null
    this.deadlineTimer = null
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.clearHeartbeat()
  }

  private rejectPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
  }

  private setStatus(status: ClientStatus): void {
    if (this.clientStatus === status) return
    this.clientStatus = status
    for (const handler of this.statusHandlers) handler(status)
  }
}

export function defaultSocketUrl(loc: Pick<Location, 'protocol' | 'host'>): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/api/ws`
}

function parseFrame(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string') return null
  try {
    const frame: unknown = JSON.parse(raw)
    return isRecord(frame) ? frame : null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
