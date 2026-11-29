import { describe, expect, it, vi } from 'vitest'
import { checkHello, createTicketBroker, TicketError, type ChildHandle } from '../../../server/tickets'

class FakeChild implements ChildHandle {
  lines: ((line: string) => void)[] = []
  exits: ((code: number | null) => void)[] = []
  writes: string[] = []
  killed = false
  writeLine(line: string) { this.writes.push(line) }
  onLine(cb: (line: string) => void) { this.lines.push(cb) }
  onExit(cb: (code: number | null) => void) { this.exits.push(cb) }
  kill() { this.killed = true }
  line(value: unknown) { for (const cb of this.lines) cb(JSON.stringify(value)) }
  exit(code: number | null) { for (const cb of this.exits) cb(code) }
}
const hello = { type: 'hello', protocol: 1, endpoint: { api_origin: 'http://127.0.0.1:9000', capabilities: ['session-authority-v1', 'event-replay-v1'], runtime_protocol: 1, instance_id: 'instance' } }

describe('ticket broker', () => {
  it('validates hello protocol and capability requirements', () => {
    expect(checkHello(JSON.stringify(hello))).toEqual({ kind: 'ok', endpoint: { apiOrigin: 'http://127.0.0.1:9000', capabilities: ['session-authority-v1', 'event-replay-v1'], runtimeProtocol: 1, instanceId: 'instance' } })
    expect(checkHello(JSON.stringify({ ...hello, protocol: 2 }))).toMatchObject({ kind: 'incompatible', health: { state: 'incompatible', found: { protocol: 2 } } })
    expect(checkHello('{')).toEqual({ kind: 'error', detail: 'Malformed ticket hello' })
  })

  it('serializes mints, matches reply ids, and never exposes tickets in events', async () => {
    const child = new FakeChild()
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn: vi.fn(() => child) })
    const events: unknown[] = []
    broker.onEvent((event) => events.push(event))
    broker.start()
    child.line(hello)
    const first = broker.mint()
    const second = broker.mint()
    expect(JSON.parse(child.writes[0] ?? '')).toEqual({ id: 1, purpose: 'interactive' })
    child.line({ id: 1, ok: true, ticket: 'secret-one', expires_in: 30 })
    await expect(first).resolves.toEqual({ ticket: 'secret-one', apiOrigin: 'http://127.0.0.1:9000' })
    expect(JSON.parse(child.writes[1] ?? '')).toEqual({ id: 2, purpose: 'interactive' })
    child.line({ id: 2, ok: true, ticket: 'secret-two', expires_in: 30 })
    await expect(second).resolves.toEqual({ ticket: 'secret-two', apiOrigin: 'http://127.0.0.1:9000' })
    expect(JSON.stringify(events)).not.toContain('secret-')
  })

  it('rejects unavailable tickets and emits no further events from that child', async () => {
    const child = new FakeChild()
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn: () => child, mintTimeoutMs: 1 })
    const events: unknown[] = []
    broker.onEvent((event) => events.push(event))
    broker.start(); child.line(hello)
    const refused = broker.mint()
    child.line({ id: 1, ok: false, error: { code: 'ticket_unavailable', message: 'gateway refused the ticket' } })
    await expect(refused).rejects.toMatchObject({ code: 'ticket_unavailable' })
    expect(child.killed).toBe(true)
    child.line(hello)
    expect(events).toHaveLength(2)
    await expect(broker.mint()).rejects.toBeInstanceOf(TicketError)
  })

  it('rejects pending and queued mints when the child exits', async () => {
    const child = new FakeChild()
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn: () => child })
    const events: unknown[] = []
    broker.onEvent((event) => events.push(event))
    broker.start(); child.line(hello)
    const pending = broker.mint()
    const queued = broker.mint()
    child.exit(1)
    await expect(pending).rejects.toMatchObject({ code: 'lost' })
    await expect(queued).rejects.toMatchObject({ code: 'lost' })
    expect(events).toHaveLength(2)
    expect(events[1]).toEqual({ type: 'lost', detail: 'Ticket child exited' })
  })

  it('treats a mint timeout as child loss', async () => {
    vi.useFakeTimers()
    try {
      const child = new FakeChild()
      const broker = createTicketBroker({ hermesBin: 'hermes', spawn: () => child, mintTimeoutMs: 10 })
      const events: unknown[] = []
      broker.onEvent((event) => events.push(event))
      broker.start(); child.line(hello)
      const pending = broker.mint().catch((error: unknown) => error)
      const queued = broker.mint().catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(10)
      expect(await pending).toMatchObject({ code: 'lost' })
      expect(await queued).toMatchObject({ code: 'lost' })
      expect(child.killed).toBe(true)
      expect(events).toHaveLength(2)
      await expect(broker.mint()).rejects.toMatchObject({ code: 'not_ready' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('kills incompatible children and respawns on the next start', () => {
    const incompatible = new FakeChild()
    const replacement = new FakeChild()
    const spawn = vi.fn()
      .mockReturnValueOnce(incompatible)
      .mockReturnValueOnce(replacement)
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn })
    const events: unknown[] = []
    broker.onEvent((event) => events.push(event))
    broker.start()
    incompatible.line({ ...hello, protocol: 2 })
    incompatible.line(hello)
    expect(incompatible.killed).toBe(true)
    expect(events).toHaveLength(1)
    broker.start()
    expect(spawn).toHaveBeenCalledTimes(2)
    replacement.line(hello)
    expect(events).toHaveLength(2)
  })

  it('handles an error hello as a loss and permits a synchronous restart', () => {
    const failed = new FakeChild()
    const replacement = new FakeChild()
    const spawn = vi.fn()
      .mockReturnValueOnce(failed)
      .mockReturnValueOnce(replacement)
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn })
    broker.onEvent((event) => {
      if (event.type === 'lost') broker.start()
    })
    broker.start()
    failed.line({ type: 'error', detail: 'gateway draining' })
    expect(failed.killed).toBe(true)
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('suppresses events after stop', () => {
    const child = new FakeChild()
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn: () => child })
    const events: unknown[] = []
    broker.onEvent((event) => events.push(event))
    broker.start()
    broker.stop()
    child.line(hello)
    child.exit(1)
    expect(events).toEqual([])
  })

  it('keeps the child available after a refusal other than ticket_unavailable', async () => {
    const child = new FakeChild()
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn: () => child })
    broker.start(); child.line(hello)
    const refused = broker.mint()
    child.line({ id: 1, ok: false, error: { code: 'not_authorized' } })
    await expect(refused).rejects.toMatchObject({ code: 'not_authorized' })
    expect(child.killed).toBe(false)
    expect(broker.endpoint()).not.toBeNull()
  })

  it('restarts after loss', () => {
    const lost = new FakeChild()
    const replacement = new FakeChild()
    const spawn = vi.fn()
      .mockReturnValueOnce(lost)
      .mockReturnValueOnce(replacement)
    const broker = createTicketBroker({ hermesBin: 'hermes', spawn })
    broker.start(); lost.line(hello)
    lost.exit(1)
    broker.start()
    expect(spawn).toHaveBeenCalledTimes(2)
    replacement.line(hello)
    expect(broker.endpoint()).toMatchObject({ instanceId: 'instance' })
  })
})
