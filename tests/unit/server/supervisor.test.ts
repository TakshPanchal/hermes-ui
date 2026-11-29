import { describe, expect, it, vi } from 'vitest'
import { createSupervisor, nextDelay } from '../../../server/supervisor'
import type { BrokerEvent, TicketBroker } from '../../../server/tickets'

function broker(): TicketBroker & { emit(event: BrokerEvent): void; starts: number; stops: number } {
  const listeners = new Set<(event: BrokerEvent) => void>()
  return {
    starts: 0, stops: 0,
    start() { this.starts += 1 }, stop() { this.stops += 1 }, endpoint() { return null },
    mint: vi.fn(async () => ({ ticket: 'ticket', apiOrigin: 'http://127.0.0.1:9' })),
    onEvent(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    emit(event) { for (const listener of listeners) listener(event) },
  }
}

describe('supervisor', () => {
  it('calculates capped exponential delays', () => {
    expect(nextDelay(null, 500, 5000)).toBe(500)
    expect(nextDelay(500, 500, 5000)).toBe(1000)
    expect(nextDelay(4000, 500, 5000)).toBe(5000)
  })

  it('becomes ready after ensure and reconnects after ticket loss', async () => {
    const ensure = vi.fn().mockResolvedValueOnce({ kind: 'ready' }).mockResolvedValueOnce({ kind: 'ready' })
    const tickets = broker()
    const sleep = vi.fn(async () => {})
    const supervisor = createSupervisor({ starter: { ensure }, broker: tickets, sleep })
    supervisor.start()
    await vi.waitFor(() => expect(tickets.starts).toBe(1))
    tickets.emit({ type: 'ready', endpoint: { apiOrigin: 'http://127.0.0.1:9', capabilities: [], runtimeProtocol: 1, instanceId: 'a' } })
    await vi.waitFor(() => expect(supervisor.health()).toEqual({ state: 'ready' }))
    tickets.emit({ type: 'lost', detail: 'exited' })
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledWith(500, expect.any(AbortSignal)))
    await vi.waitFor(() => expect(ensure).toHaveBeenCalledTimes(2))
    supervisor.stop()
    expect(tickets.stops).toBe(1)
  })

  it('does not mint while not ready and stops after fatal ensure', async () => {
    const tickets = broker()
    const supervisor = createSupervisor({ starter: { ensure: vi.fn(async () => ({ kind: 'fatal', health: { state: 'no-cli' } } as const)) }, broker: tickets })
    supervisor.start()
    await vi.waitFor(() => expect(supervisor.health()).toEqual({ state: 'no-cli' }))
    await expect(supervisor.mint()).rejects.toMatchObject({ code: 'not_ready' })
  })
  it('cancels an in-flight backoff and settles the broker wait on stop', async () => {
    const tickets = broker()
    const { promise, resolve } = Promise.withResolvers<void>()
    const sleep = vi.fn((_ms: number, signal: AbortSignal) => {
      signal.addEventListener('abort', () => resolve(), { once: true })
      return promise
    })
    const supervisor = createSupervisor({
      starter: { ensure: vi.fn(async () => ({ kind: 'retry', health: { state: 'starting' } } as const)) },
      broker: tickets,
      sleep,
    })

    supervisor.start()
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledWith(2000, expect.any(AbortSignal)))
    supervisor.stop()
    await vi.waitFor(() => expect(tickets.stops).toBe(1))
    expect(sleep.mock.calls[0]?.[1].aborted).toBe(true)
  })
})
