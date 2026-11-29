import { describe, expect, it, vi } from 'vitest'
import type { ClientStatus, GatewayClientLike } from '../../../src/gateway/client'
import { createConnectionStore, screenFor } from '../../../src/state/connection'

function fakeClient(status: ClientStatus): GatewayClientLike & { emitStatus(next: ClientStatus): void } {
  const handlers = new Set<(next: ClientStatus) => void>()
  let current = status
  return {
    get status() { return current },
    request: async () => undefined as never,
    onEvent: () => () => undefined,
    onStatus(handler) { handlers.add(handler); return () => handlers.delete(handler) },
    onReady: () => () => undefined,
    emitStatus(next) { current = next; for (const handler of handlers) handler(next) },
  }
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(resolvePromise => { resolve = resolvePromise })
  return { promise, resolve }
}

describe('connection state', () => {
  it('prioritizes protocol incompatibility and preserves the app during reconnect', () => {
    expect(screenFor(null, 'incompatible', false)).toBe('incompatible')
    expect(screenFor({ state: 'failed', detail: 'nope' }, 'connecting', false)).toBe('failed')
    expect(screenFor({ state: 'starting' }, 'reconnecting', true)).toBe('app')
    expect(screenFor(null, 'connecting', false)).toBe('connecting')
  })

  it('polls injected health until both health and client are ready', async () => {
    vi.useFakeTimers()
    try {
      const client = fakeClient('connecting')
      const fetchHealth = vi.fn().mockResolvedValue({ state: 'ready' })
      const store = createConnectionStore({ client, fetchHealth, pollMs: 10 })
      await Promise.resolve()
      expect(fetchHealth).toHaveBeenCalledTimes(1)
      expect(store.screen()).toBe('connecting')

      await vi.advanceTimersByTimeAsync(10)
      expect(fetchHealth).toHaveBeenCalledTimes(2)
      client.emitStatus('ready')
      expect(store.screen()).toBe('app')

      await vi.advanceTimersByTimeAsync(10)
      expect(fetchHealth).toHaveBeenCalledTimes(2)
      store.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not overlap a pending health check or update after disposal', async () => {
    vi.useFakeTimers()
    try {
      const first = deferred<{ state: 'failed' }>()
      const replacement = deferred<{ state: 'ready' }>()
      const client = fakeClient('ready')
      const fetchHealth = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(replacement.promise)
      const store = createConnectionStore({ client, fetchHealth, pollMs: 10 })

      client.emitStatus('reconnecting')
      await vi.advanceTimersByTimeAsync(10)
      expect(fetchHealth).toHaveBeenCalledTimes(1)
      first.resolve({ state: 'failed' })
      await Promise.resolve()
      await Promise.resolve()
      expect(fetchHealth).toHaveBeenCalledTimes(2)
      expect(store.health()).toBeNull()
      store.dispose()
      replacement.resolve({ state: 'ready' })
      await Promise.resolve()
      expect(store.health()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('continues polling when an injected health check throws synchronously', async () => {
    vi.useFakeTimers()
    try {
      const client = fakeClient('connecting')
      const fetchHealth = vi.fn(() => { throw new Error('network unavailable') })
      const store = createConnectionStore({ client, fetchHealth, pollMs: 10 })

      await Promise.resolve()
      await Promise.resolve()
      expect(store.health()).toEqual({ state: 'failed', detail: 'Unable to reach Hermes UI' })
      await vi.advanceTimersByTimeAsync(10)
      expect(fetchHealth).toHaveBeenCalledTimes(2)
      store.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('restarts health polling when a ready client reconnects', async () => {
    vi.useFakeTimers()
    try {
      const client = fakeClient('ready')
      const fetchHealth = vi.fn().mockResolvedValue({ state: 'ready' })
      const store = createConnectionStore({ client, fetchHealth, pollMs: 10 })
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(10)
      expect(fetchHealth).toHaveBeenCalledTimes(1)

      client.emitStatus('reconnecting')
      expect(fetchHealth).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(10)
      expect(fetchHealth).toHaveBeenCalledTimes(3)

      client.emitStatus('ready')
      await vi.advanceTimersByTimeAsync(10)
      expect(fetchHealth).toHaveBeenCalledTimes(3)
      store.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
