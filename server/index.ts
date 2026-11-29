import { resolve, sep } from 'node:path'
import { readConfig, type ServerConfig } from './config'
import { createGatewayStarter } from './gateway'
import { createGuard } from './guard'
import { createSupervisor, type Supervisor } from './supervisor'
import { createTicketBroker } from './tickets'
import { createWsHandlers, type ProxySocketData } from './ws'

export const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
} as const

function secure(response: Response): Response {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value)
  return response
}

export interface RunningServer {
  url: string
  stop(): Promise<void>
}

export function startServer(cfg: ServerConfig, deps?: { supervisor?: Supervisor }): RunningServer {
  const supervisor = deps?.supervisor ?? createSupervisor({
    starter: createGatewayStarter({ hermesBin: cfg.hermesBin }),
    broker: createTicketBroker({ hermesBin: cfg.hermesBin }),
  })
  const guard = createGuard(cfg)

  let server: ReturnType<typeof Bun.serve<ProxySocketData>>
  server = Bun.serve<ProxySocketData>({
    hostname: '127.0.0.1',
    port: cfg.port,
    websocket: createWsHandlers({
      mint: () => supervisor.mint(),
      log: (line) => console.error(line),
    }),
    async fetch(request) {
      const isUpgrade = request.headers.get('upgrade')?.toLowerCase() === 'websocket'
      const rejected = guard.check(request, isUpgrade)
      if (rejected !== null) return secure(rejected)

      const path = new URL(request.url).pathname
      if (request.method === 'GET' && path === '/api/health') {
        return secure(Response.json(supervisor.health(), { headers: { 'cache-control': 'no-store' } }))
      }
      if (path === '/api/ws') {
        return server.upgrade(request, { data: { upstream: null, buffered: [], bufferedBytes: 0, closed: false } })
          ? undefined
          : secure(new Response('Upgrade failed', { status: 400 }))
      }
      if (path.startsWith('/api/')) return secure(new Response('Not found', { status: 404 }))
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return secure(new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } }))
      }
      const relative = path === '/' ? 'index.html' : path.slice(1)
      const target = resolve(cfg.distDir, relative)
      const root = `${resolve(cfg.distDir)}${sep}`
      const file = target.startsWith(root) ? Bun.file(target) : Bun.file(resolve(cfg.distDir, 'index.html'))
      if (await file.exists()) return secure(new Response(file))
      return secure(new Response(Bun.file(resolve(cfg.distDir, 'index.html'))))
    },
  })
  supervisor.start()
  return {
    url: `http://127.0.0.1:${server.port}`,
    async stop() {
      server.stop(true)
      supervisor.stop()
    },
  }
}

if (import.meta.main) {
  const cfg = readConfig(process.env)
  const running = startServer(cfg)
  console.log(`Hermes UI on http://127.0.0.1:${cfg.port}`)
  const stop = async () => {
    try {
      await running.stop()
    } finally {
      process.exit(0)
    }
  }
  process.once('SIGINT', () => { void stop() })
  process.once('SIGTERM', () => { void stop() })
}
