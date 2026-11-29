import { describe, expect, it } from 'vitest'
import { createWsHandlers, MAX_PREOPEN_BUFFER_BYTES, relayCloseCode, upstreamUrl } from '../../../server/ws'

describe('WebSocket proxy helpers', () => {
  it('turns a gateway HTTP origin into its private WebSocket endpoint', () => {
    expect(upstreamUrl('http://127.0.0.1:59469')).toBe('ws://127.0.0.1:59469/api/ws')
    expect(upstreamUrl('https://localhost:59469/base')).toBe('wss://localhost:59469/api/ws')
  })

  it.each([1000, 1001, 1002, 1003, 1007, 1014, 3000, 4999])('relays valid close code %i', (code) => {
    expect(relayCloseCode(code)).toBe(code)
  })

  it.each([1004, 1005, 1006, 1015, 2000, 5000])('normalizes unrelayable close code %i', (code) => {
    expect(relayCloseCode(code)).toBe(1011)
  })

  it('closes with 1009 when pre-open frames exceed the bounded buffer', () => {
    const handlers = createWsHandlers({ mint: async () => ({ ticket: 'fixture', apiOrigin: 'http://127.0.0.1:1' }) })
    const socket = {
      data: { upstream: null, buffered: [], bufferedBytes: 0, closed: false },
      close: (code: number) => { socket.closedWith = code },
      closedWith: undefined as number | undefined,
    }

    handlers.message?.(socket as never, 'x'.repeat(MAX_PREOPEN_BUFFER_BYTES))
    handlers.message?.(socket as never, 'x')

    expect(socket.data.buffered).toHaveLength(1)
    expect(socket.data.bufferedBytes).toBe(MAX_PREOPEN_BUFFER_BYTES)
    expect(socket.closedWith).toBe(1009)
  })
})
