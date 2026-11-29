import type { AnyGatewayEvent, MethodName, ParamsOf, ResultOf } from '../src/gateway/protocol'

export interface Hello {
  apiOrigin: string
  capabilities: string[]
  runtimeProtocol: number
}

interface JsonRecord {
  [key: string]: unknown
}

interface PendingRequest {
  method: string
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

interface EventWaiter {
  pred: (event: AnyGatewayEvent) => boolean
  resolve: (event: AnyGatewayEvent) => void
  reject: (reason: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : null
}

function errorMessage(value: unknown): string {
  if (typeof value === 'string') return value
  if (asRecord(value)?.message && typeof asRecord(value)?.message === 'string') {
    return asRecord(value)?.message as string
  }
  return JSON.stringify(value)
}

export function parseHello(line: string): Hello {
  const frame = asRecord(JSON.parse(line))
  if (!frame) throw new Error('ticket hello is not an object')
  if (frame.type === 'error') throw new Error(errorMessage(frame.error))
  const endpoint = asRecord(frame.endpoint)
  if (!endpoint) throw new Error('ticket hello is missing endpoint')
  const apiOrigin = endpoint.api_origin
  const capabilities = endpoint.capabilities
  const runtimeProtocol = endpoint.runtime_protocol
  if (
    typeof apiOrigin !== 'string' ||
    !Array.isArray(capabilities) ||
    !capabilities.every((capability) => typeof capability === 'string') ||
    typeof runtimeProtocol !== 'number'
  ) {
    throw new Error('ticket hello is missing endpoint')
  }
  return { apiOrigin, capabilities, runtimeProtocol }
}

export function frameToEvent(frame: unknown): AnyGatewayEvent | null {
  const record = asRecord(frame)
  if (!record || record.method !== 'event') return null
  const params = asRecord(record.params)
  if (!params || typeof params.type !== 'string' || !('payload' in params)) return null
  return params as unknown as AnyGatewayEvent
}

export function anonymizeFixture(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(anonymizeFixture)
  const record = asRecord(value)
  if (record === null) return value

  const anonymized: JsonRecord = {}
  for (const [key, child] of Object.entries(record)) {
    if (key === 'system_prompt' && typeof child === 'string') {
      anonymized[key] = '[fixture system prompt]'
    } else if (key === 'skills') {
      anonymized[key] = []
    } else if (key === 'mcp_servers') {
      anonymized[key] = [{ name: 'fixture-mcp', status: 'unavailable' }]
    } else if (key === 'profile_id' && typeof child === 'string') {
      anonymized[key] = 'fixture-profile'
    } else if ((key === 'cwd' || key === 'workspace') && typeof child === 'string') {
      anonymized[key] = '/tmp/hermes-ui-fixture'
    } else if (key === 'git_branch' && typeof child === 'string') {
      anonymized[key] = 'main'
    } else if (key === 'path' && typeof child === 'string' && child.startsWith('/')) {
      anonymized[key] = '/tmp/hermes-ui-fixture/cache/upload.png'
    } else {
      anonymized[key] = anonymizeFixture(child)
    }
  }
  return anonymized
}

export function anonymizeSessionRows(rows: unknown[], limit: number): Record<string, unknown>[] {
  const records = rows.map(asRecord).filter((row): row is JsonRecord => row !== null)
  const selected = records.slice(0, limit)
  if (!selected.some((row) => row.cwd === null || row.preview === null)) {
    const nullable = records.slice(limit).find((row) => row.cwd === null || row.preview === null)
    if (nullable && selected.length) selected[selected.length - 1] = nullable
  }
  return selected.map((row, index) => {
    const sessionId = `fixture-session-${index + 1}`
    const anonymized = anonymizeFixture(row) as JsonRecord
    for (const field of ['session_id', 'id', 'resolved_id']) {
      if (typeof anonymized[field] === 'string') anonymized[field] = sessionId
    }
    for (const field of ['title', 'preview', 'last_reply']) {
      if (typeof anonymized[field] === 'string') anonymized[field] = '[fixture]'
    }
    return anonymized
  })
}

export interface LiveSession {
  hello: Hello
  request<M extends MethodName>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>>
  events: AnyGatewayEvent[]
  waitFor(pred: (ev: AnyGatewayEvent) => boolean, timeoutMs: number): Promise<AnyGatewayEvent>
  close(): Promise<void>
}

export async function openLiveSession(opts: { hermesBin?: string } = {}): Promise<LiveSession> {
  const ticketChild = Bun.spawn(
    [opts.hermesBin ?? process.env.HERMES_BIN ?? 'hermes', 'gateway', 'tickets', '--serve', '--json'],
    { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
  )
  if (!ticketChild.stdin || !ticketChild.stdout) throw new Error('could not open ticket child pipes')

  const lineReader = ticketChild.stdout.pipeThrough(new TextDecoderStream()).getReader()
  let buffered = ''
  async function readLine(): Promise<string> {
    for (;;) {
      const newline = buffered.indexOf('\n')
      if (newline >= 0) {
        const line = buffered.slice(0, newline)
        buffered = buffered.slice(newline + 1)
        return line
      }
      const chunk = await lineReader.read()
      if (chunk.done) throw new Error('ticket child closed before replying')
      buffered += chunk.value
    }
  }

  const hello = parseHello(await readLine())
  ticketChild.stdin.write(`${JSON.stringify({ id: 1, purpose: 'interactive' })}\n`)
  const ticketReply = asRecord(JSON.parse(await readLine()))
  if (!ticketReply?.ok || typeof ticketReply.ticket !== 'string') {
    throw new Error(`ticket mint failed: ${errorMessage(ticketReply?.error)}`)
  }

  const socket = new WebSocket(`${hello.apiOrigin.replace(/^http/, 'ws')}/api/ws`, [
    'hermes-gateway-v1',
    `hermes-gateway-ticket.${ticketReply.ticket}`,
  ])
  const events: AnyGatewayEvent[] = []
  const pending = new Map<string, PendingRequest>()
  const waiters = new Set<EventWaiter>()
  let nextId = 2

  function rejectAll(reason: Error): void {
    for (const request of pending.values()) {
      clearTimeout(request.timeout)
      request.reject(reason)
    }
    pending.clear()
    for (const waiter of waiters) {
      clearTimeout(waiter.timeout)
      waiter.reject(reason)
    }
    waiters.clear()
  }

  function deliverEvent(event: AnyGatewayEvent): void {
    events.push(event)
    for (const waiter of [...waiters]) {
      if (!waiter.pred(event)) continue
      clearTimeout(waiter.timeout)
      waiters.delete(waiter)
      waiter.resolve(event)
    }
  }

  socket.addEventListener('message', (message) => {
    let frame: unknown
    try {
      frame = JSON.parse(String(message.data))
    } catch {
      return
    }
    const event = frameToEvent(frame)
    if (event) {
      deliverEvent(event)
      return
    }
    const record = asRecord(frame)
    if (!record || typeof record.id !== 'string') return
    const request = pending.get(record.id)
    if (!request) return
    clearTimeout(request.timeout)
    pending.delete(record.id)
    if ('error' in record) request.reject(new Error(`${request.method}: ${errorMessage(record.error)}`))
    else request.resolve(record.result)
  })
  socket.addEventListener('error', () => rejectAll(new Error('gateway WebSocket error')))
  socket.addEventListener('close', () => rejectAll(new Error('gateway WebSocket closed')))

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('gateway WebSocket open timed out')), 30_000)
    socket.addEventListener('open', () => {
      clearTimeout(timeout)
      resolve()
    }, { once: true })
    socket.addEventListener('error', () => {
      clearTimeout(timeout)
      reject(new Error('gateway WebSocket error'))
    }, { once: true })
  })

  const live: LiveSession = {
    hello,
    events,
    request<M extends MethodName>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>> {
      const id = String(nextId++)
      return new Promise<ResultOf<M>>((resolve, reject) => {
        const timeout = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`${method} timed out`))
        }, 30_000)
        pending.set(id, {
          method,
          resolve: (result) => resolve(result as ResultOf<M>),
          reject,
          timeout,
        })
        socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      })
    },
    waitFor(pred: (event: AnyGatewayEvent) => boolean, timeoutMs: number): Promise<AnyGatewayEvent> {
      const seen = events.find(pred)
      if (seen) return Promise.resolve(seen)
      return new Promise<AnyGatewayEvent>((resolve, reject) => {
        const waiter: EventWaiter = {
          pred,
          resolve,
          reject,
          timeout: setTimeout(() => {
            waiters.delete(waiter)
            reject(new Error('gateway event wait timed out'))
          }, timeoutMs),
        }
        waiters.add(waiter)
      })
    },
    async close(): Promise<void> {
      if (socket.readyState < WebSocket.CLOSING) socket.close()
      ticketChild.stdin.end()
      await ticketChild.exited
    },
  }

  await live.waitFor((event) => event.type === 'gateway.ready', 30_000)
  await live.request('client.capabilities', {
    client: { name: 'hermes-ui-spike', version: '0', kind: 'gui' },
  })
  return live
}
