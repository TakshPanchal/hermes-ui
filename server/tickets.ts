import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Health } from '../shared/health'

export const TICKETS_ARGS = ['gateway', 'tickets', '--serve', '--json'] as const
export const REQUIRED_CAPABILITIES = ['session-authority-v1', 'event-replay-v1'] as const
export const EXPECTED = { protocol: 1, runtimeProtocol: 1, capabilities: [...REQUIRED_CAPABILITIES] }

export interface TicketEndpoint {
  apiOrigin: string
  capabilities: string[]
  runtimeProtocol: number
  instanceId: string
}

export type HelloCheck =
  | { kind: 'ok'; endpoint: TicketEndpoint }
  | { kind: 'incompatible'; health: Health }
  | { kind: 'error'; detail: string }

export function checkHello(line: string): HelloCheck {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return { kind: 'error', detail: 'Malformed ticket hello' }
  }
  if (typeof value !== 'object' || value === null) return { kind: 'error', detail: 'Malformed ticket hello' }

  const record = value as Record<string, unknown>
  if (record.type === 'error') return { kind: 'error', detail: 'Ticket child reported an error' }

  const endpoint = record.endpoint
  if (record.type !== 'hello' || typeof endpoint !== 'object' || endpoint === null) {
    return { kind: 'error', detail: 'Malformed ticket hello' }
  }

  const data = endpoint as Record<string, unknown>
  const found = {
    protocol: typeof record.protocol === 'number' ? record.protocol : undefined,
    runtimeProtocol: typeof data.runtime_protocol === 'number' ? data.runtime_protocol : undefined,
    capabilities: Array.isArray(data.capabilities)
      ? data.capabilities.filter((item): item is string => typeof item === 'string')
      : undefined,
  }
  const compatible = found.protocol === 1
    && found.runtimeProtocol === 1
    && REQUIRED_CAPABILITIES.every((capability) => found.capabilities?.includes(capability))

  if (!compatible) {
    return {
      kind: 'incompatible',
      health: {
        state: 'incompatible',
        detail: 'Hermes gateway protocol is incompatible',
        found,
        expected: EXPECTED,
      },
    }
  }
  if (typeof data.api_origin !== 'string' || typeof data.instance_id !== 'string' || found.capabilities === undefined) {
    return { kind: 'error', detail: 'Malformed ticket hello' }
  }

  return {
    kind: 'ok',
    endpoint: {
      apiOrigin: data.api_origin,
      capabilities: found.capabilities,
      runtimeProtocol: found.runtimeProtocol!,
      instanceId: data.instance_id,
    },
  }
}

export interface ChildHandle {
  writeLine(line: string): void
  onLine(cb: (line: string) => void): void
  onExit(cb: (code: number | null) => void): void
  kill(): void
}

export type SpawnChild = (
  bin: string,
  args: readonly string[],
  env: Record<string, string | undefined>,
) => ChildHandle

export const spawnChild: SpawnChild = (bin, args, env) => {
  const child = spawn(bin, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  child.stdin.on('error', () => {})
  return {
    writeLine(line) { child.stdin.write(`${line}\n`) },
    onLine(cb) { lines.on('line', cb) },
    onExit(cb) {
      child.once('error', () => cb(null))
      child.once('close', (code) => cb(code))
    },
    kill() { child.kill() },
  }
}

export class TicketError extends Error {
  constructor(readonly code: string, message = code) {
    super(message)
  }
}

export type BrokerEvent =
  | { type: 'ready'; endpoint: TicketEndpoint }
  | { type: 'incompatible'; health: Health }
  | { type: 'lost'; detail: string }

export interface TicketBroker {
  start(): void
  mint(): Promise<{ ticket: string; apiOrigin: string }>
  endpoint(): TicketEndpoint | null
  stop(): void
  onEvent(cb: (ev: BrokerEvent) => void): () => void
}

interface Requester {
  resolve(value: { ticket: string; apiOrigin: string }): void
  reject(error: TicketError): void
}

interface Pending extends Requester {
  id: number
  timer: ReturnType<typeof setTimeout>
}

export function createTicketBroker(opts: {
  hermesBin: string
  env?: Record<string, string | undefined>
  spawn?: SpawnChild
  mintTimeoutMs?: number
}): TicketBroker {
  const makeChild = opts.spawn ?? spawnChild
  const env = opts.env ?? process.env
  const timeout = opts.mintTimeoutMs ?? 5000
  const listeners = new Set<(event: BrokerEvent) => void>()
  const queue: Requester[] = []
  let child: ChildHandle | null = null
  let currentEndpoint: TicketEndpoint | null = null
  let pending: Pending | null = null
  let serial = 0
  let stopped = false
  let terminal = false

  const emit = (event: BrokerEvent) => {
    for (const listener of listeners) listener(event)
  }
  const rejectRequests = () => {
    if (pending !== null) {
      clearTimeout(pending.timer)
      pending.reject(new TicketError('lost'))
      pending = null
    }
    for (const request of queue.splice(0)) request.reject(new TicketError('lost'))
  }
  const sendNext = () => {
    if (pending !== null || child === null || currentEndpoint === null) return
    const request = queue.shift()
    if (request === undefined) return

    const id = ++serial
    const timer = setTimeout(() => {
      if (pending?.id === id) lose('Ticket mint timed out')
    }, timeout)
    pending = { ...request, id, timer }
    child.writeLine(JSON.stringify({ id, purpose: 'interactive' }))
  }
  const lose = (detail: string) => {
    terminal = true
    const dead = child
    child = null
    dead!.kill()
    currentEndpoint = null
    rejectRequests()
    if (!stopped) emit({ type: 'lost', detail })
  }

  return {
    start() {
      if (child !== null) return
      stopped = false
      terminal = false
      const spawned = makeChild(opts.hermesBin, TICKETS_ARGS, env)
      child = spawned
      spawned.onLine((line) => {
        if (terminal || spawned !== child || stopped) return
        if (currentEndpoint === null && pending === null) {
          const result = checkHello(line)
          if (result.kind === 'ok') {
            currentEndpoint = result.endpoint
            emit({ type: 'ready', endpoint: result.endpoint })
            sendNext()
            return
          }
          terminal = true
          const dead = child
          child = null
          dead!.kill()
          emit(result.kind === 'incompatible'
            ? { type: 'incompatible', health: result.health }
            : { type: 'lost', detail: result.detail })
          return
        }
        if (pending === null) return

        let reply: unknown
        try {
          reply = JSON.parse(line)
        } catch {
          return
        }
        if (typeof reply !== 'object' || reply === null) return

        const value = reply as Record<string, unknown>
        if (value.id !== pending.id) return

        const active = pending
        clearTimeout(active.timer)
        pending = null
        if (value.ok === true && typeof value.ticket === 'string' && currentEndpoint !== null) {
          active.resolve({ ticket: value.ticket, apiOrigin: currentEndpoint.apiOrigin })
        } else {
          const error = typeof value.error === 'object' && value.error !== null
            ? value.error as Record<string, unknown>
            : {}
          const code = typeof error.code === 'string' ? error.code : 'refused'
          active.reject(new TicketError(code))
          if (code === 'ticket_unavailable') lose('Gateway refused the ticket')
        }
        sendNext()
      })
      spawned.onExit(() => {
        if (spawned === child) lose('Ticket child exited')
      })
    },
    mint() {
      if (child === null || currentEndpoint === null || terminal) {
        return Promise.reject(new TicketError('not_ready'))
      }
      return new Promise((resolve, reject) => {
        queue.push({ resolve, reject })
        sendNext()
      })
    },
    endpoint() { return currentEndpoint },
    stop() {
      stopped = true
      currentEndpoint = null
      rejectRequests()
      child?.kill()
      child = null
    },
    onEvent(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
  }
}
