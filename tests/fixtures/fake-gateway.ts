import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage } from 'node:http'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'

export interface FakeGatewayConnection {
  protocols: string[]
  headers: Record<string, string>
}

export async function startFakeGateway(opts: { ticketLog: string }): Promise<{
  origin: string
  connections: FakeGatewayConnection[]
  close(): Promise<void>
}> {
  const connections: FakeGatewayConnection[] = []
  const used = new Set<string>()
  const http = createServer()
  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => protocols.has('hermes-gateway-v1') ? 'hermes-gateway-v1' : false,
  })

  http.on('upgrade', async (request, socket, head) => {
    if (request.url !== '/api/ws') {
      socket.destroy()
      return
    }
    const protocols = (request.headers['sec-websocket-protocol'] ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
    const issued = new Set((await readFile(opts.ticketLog, 'utf8').catch(() => '')).split(/\r?\n/).filter(Boolean))
    const ticket = protocols.find((protocol) => protocol.startsWith('hermes-gateway-ticket.'))?.slice('hermes-gateway-ticket.'.length)
    if (!protocols.includes('hermes-gateway-v1') || ticket === undefined || !issued.has(ticket) || used.has(ticket)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }
    used.add(ticket)
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request, protocols))
  })

  wss.on('connection', (socket: WebSocket, request: IncomingMessage, protocols: string[]) => {
    connections.push({
      protocols,
      headers: Object.fromEntries(Object.entries(request.headers).flatMap(([key, value]) => typeof value === 'string' ? [[key, value]] : [])),
    })
    socket.send(JSON.stringify({
      jsonrpc: '2.0',
      method: 'event',
      params: {
        type: 'gateway.ready',
        payload: { skin: {}, change_events: true, replay_epoch: 'e1', heartbeat: true, session_authority: true },
      },
    }))
    socket.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        socket.send(data, { binary: true })
        return
      }
      const request = JSON.parse(data.toString())
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { echo: request.method } }))
    })
  })

  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  const address = http.address()
  if (address === null || typeof address === 'string') throw new Error('fake gateway did not bind TCP')

  return {
    origin: `http://127.0.0.1:${address.port}`,
    connections,
    close: async () => {
      await new Promise<void>((resolve) => wss.close(() => resolve()))
      await new Promise<void>((resolve) => http.close(() => resolve()))
    },
  }
}
