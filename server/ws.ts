export const GATEWAY_SUBPROTOCOL = 'hermes-gateway-v1'
export const TICKET_PREFIX = 'hermes-gateway-ticket.'

// A 25 MiB image expands beyond 33 MiB when base64 encoded in one JSON-RPC frame.
export const MAX_PROXY_PAYLOAD_LENGTH = 64 * 1024 * 1024
export const MAX_PREOPEN_BUFFER_BYTES = 1024 * 1024

export function upstreamUrl(apiOrigin: string): string {
  const url = new URL(apiOrigin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = '/api/ws'
  url.search = ''
  url.hash = ''
  return url.toString()
}

export function relayCloseCode(code: number): number {
  return (code >= 1000 && code <= 1003) || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999)
    ? code
    : 1011
}

export interface ProxySocketData {
  upstream: WebSocket | null
  buffered: (string | Uint8Array)[]
  bufferedBytes: number
  closed: boolean
}

function failureReason(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return error instanceof Error ? error.name : 'UnknownError'
}

function byteLength(frame: string | Uint8Array): number {
  return typeof frame === 'string' ? Buffer.byteLength(frame) : frame.byteLength
}

export function createWsHandlers(deps: {
  mint: () => Promise<{ ticket: string; apiOrigin: string }>
  connect?: (url: string, protocols: string[]) => WebSocket
  log?: (line: string) => void
}): import('bun').WebSocketHandler<ProxySocketData> {
  const connect = deps.connect ?? ((url, protocols) => new WebSocket(url, protocols))
  const close = (socket: import('bun').ServerWebSocket<ProxySocketData>, code: number) => {
    if (socket.data.closed) return
    socket.data.closed = true
    socket.close(relayCloseCode(code))
  }

  return {
    maxPayloadLength: MAX_PROXY_PAYLOAD_LENGTH,
    open(socket) {
      void deps.mint()
        .then(({ ticket, apiOrigin }) => {
          if (socket.data.closed) return
          const upstream = connect(upstreamUrl(apiOrigin), [GATEWAY_SUBPROTOCOL, `${TICKET_PREFIX}${ticket}`])
          socket.data.upstream = upstream
          upstream.onopen = () => {
            for (const frame of socket.data.buffered.splice(0)) upstream.send(frame)
            socket.data.bufferedBytes = 0
          }
          upstream.onmessage = (event) => {
            if (!socket.data.closed) socket.send(event.data as string | Uint8Array)
          }
          upstream.onclose = (event) => close(socket, event.code)
          upstream.onerror = () => close(socket, 1011)
        })
        .catch((error: unknown) => {
          deps.log?.(`Gateway WebSocket connection failed: ${failureReason(error)}`)
          close(socket, 1013)
        })
    },
    message(socket, message) {
      const frame = message
      const upstream = socket.data.upstream
      if (upstream?.readyState === WebSocket.OPEN) {
        upstream.send(frame)
        return
      }
      const bytes = byteLength(frame)
      if (socket.data.bufferedBytes + bytes > MAX_PREOPEN_BUFFER_BYTES) {
        close(socket, 1009)
        return
      }
      socket.data.buffered.push(frame)
      socket.data.bufferedBytes += bytes
    },
    close(socket, code) {
      socket.data.closed = true
      const upstream = socket.data.upstream
      if (upstream !== null && upstream.readyState < WebSocket.CLOSING) upstream.close(relayCloseCode(code))
    },
  }
}
