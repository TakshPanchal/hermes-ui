import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  backoffDelay,
  defaultSocketUrl,
  DisconnectedError,
  GatewayClient,
  isFenceConflict,
  RpcError,
  TimeoutError,
} from '../../../src/gateway/client'
import { FakeSocket } from './fake-socket'

afterEach(() => vi.useRealTimers())

function ready(socket: FakeSocket, replayEpoch = 'epoch-1', heartbeat = false): void {
  socket.open()
  socket.receive({
    jsonrpc: '2.0',
    method: 'event',
    params: {
      type: 'gateway.ready',
      payload: { session_authority: true, replay_epoch: replayEpoch, heartbeat },
    },
  })
}

describe('GatewayClient', () => {
  it('gates requests, identifies itself after ready, and dispatches non-ready events', async () => {
    const socket = new FakeSocket()
    const client = new GatewayClient({ url: 'ws://example.test/api/ws', version: '1.2.3', createSocket: () => socket })
    const events: string[] = []
    client.onEvent(event => events.push(event.type))
    client.connect()

    await expect(client.request('session.list', { scope: 'live', limit: 1 })).rejects.toBeInstanceOf(DisconnectedError)
    ready(socket)
    expect(client.status).toBe('ready')
    expect(JSON.parse(socket.sent[0] ?? '')).toMatchObject({
      method: 'client.capabilities',
      params: { client: { name: 'hermes-ui', version: '1.2.3', kind: 'gui' } },
    })

    socket.receive({ jsonrpc: '2.0', method: 'event', params: { type: 'sessions.changed', payload: {} } })
    expect(events).toEqual(['sessions.changed'])
  })

  it('maps RPC errors, rejects timed-out work, and rejects pending work on disconnect', async () => {
    vi.useFakeTimers()
    const socket = new FakeSocket()
    const client = new GatewayClient({ url: 'ws://example.test/api/ws', version: '0', createSocket: () => socket, requestTimeoutMs: 20 })
    client.connect()
    ready(socket)

    const rejected = client.request('session.list', { scope: 'live', limit: 1 })
    const request = JSON.parse(socket.sent[1] ?? '') as { id: number }
    socket.receive({ jsonrpc: '2.0', id: request.id, error: { code: 4001, message: 'conflict', data: { reason: 'revision_conflict', fields: ['expected_revision'] } } })
    await expect(rejected).rejects.toMatchObject({ code: 4001, reason: 'revision_conflict', fields: ['expected_revision'] })

    const timedOut = client.request('session.list', { scope: 'live', limit: 1 })
    const timeoutExpectation = expect(timedOut).rejects.toBeInstanceOf(TimeoutError)
    await vi.advanceTimersByTimeAsync(20)
    await timeoutExpectation

    const pending = client.request('session.list', { scope: 'live', limit: 1 })
    socket.close(1006, 'lost')
    await expect(pending).rejects.toBeInstanceOf(DisconnectedError)
  })

  it('answers server requests, heartbeats, detects silence, and reconnects with replay metadata', async () => {
    vi.useFakeTimers()
    const sockets: FakeSocket[] = []
    const client = new GatewayClient({
      url: 'ws://example.test/api/ws',
      version: '0',
      createSocket: () => { const socket = new FakeSocket(); sockets.push(socket); return socket },
      heartbeatIntervalMs: 10,
      heartbeatDeadlineMs: 30,
      random: () => 0.5,
    })
    const readyInfo: boolean[] = []
    client.onReady(info => readyInfo.push(info.reconnected))
    client.connect()
    ready(sockets[0]!, 'epoch-1', true)
    sockets[0]!.receive({ jsonrpc: '2.0', id: 44, method: 'secret.request', params: {} })
    expect(JSON.parse(sockets[0]!.sent[1] ?? '')).toEqual({ jsonrpc: '2.0', id: 44, error: { code: -32601, message: 'hermes-ui does not answer server requests' } })

    await vi.advanceTimersByTimeAsync(10)
    expect(JSON.parse(sockets[0]!.sent.at(-1) ?? '')).toMatchObject({ method: 'gateway.ping', params: {} })
    await vi.advanceTimersByTimeAsync(30)
    await vi.advanceTimersByTimeAsync(500)
    expect(sockets).toHaveLength(2)
    ready(sockets[1]!, 'epoch-2')
    expect(readyInfo).toEqual([false, true])
  })

  it('reconnects at the heartbeat deadline even when a half-open socket never fires close', async () => {
    vi.useFakeTimers()
    const socket = new FakeSocket()
    socket.close = vi.fn((code = 1000, reason = '') => {
      socket.readyState = 3
      socket.sent.push(`closed:${code}:${reason}`)
    })
    const client = new GatewayClient({
      url: 'ws://example.test/api/ws',
      version: '0',
      createSocket: () => socket,
      heartbeatIntervalMs: 10,
      heartbeatDeadlineMs: 30,
      random: () => 0.5,
    })
    client.connect()
    ready(socket, 'epoch-1', true)

    await vi.advanceTimersByTimeAsync(30)

    expect(socket.close).toHaveBeenCalledWith(4000, 'heartbeat timeout')
    expect(client.status).toBe('reconnecting')
  })

  it('marks an authority-less gateway incompatible without reconnecting', async () => {
    vi.useFakeTimers()
    const socket = new FakeSocket()
    const client = new GatewayClient({ url: 'ws://example.test/api/ws', version: '0', createSocket: () => socket })
    client.connect()
    socket.open()
    socket.receive({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: false, replay_epoch: 'e' } } })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(client.status).toBe('incompatible')
  })

  it('calculates jittered backoff and recognises fence errors', () => {
    expect(backoffDelay(0, () => 0)).toBe(400)
    expect(backoffDelay(9, () => 1)).toBe(12_000)
    expect(isFenceConflict(new RpcError('session.mutate', 4001, 'conflict', { reason: 'stale_epoch' }))).toBe(true)
    expect(isFenceConflict(new Error('other'))).toBe(false)
    expect(defaultSocketUrl({ protocol: 'https:', host: 'ui.test:444' })).toBe('wss://ui.test:444/api/ws')
  })
})
