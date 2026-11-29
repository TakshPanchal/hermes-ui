import type { ServerConfig } from './config'

export interface Guard {
  check(req: Request, upgrade: boolean): Response | null
}

export function createGuard(cfg: Pick<ServerConfig, 'port' | 'devOrigin'>): Guard {
  const ports = new Set([String(cfg.port)])
  if (cfg.devOrigin !== null) ports.add(new URL(cfg.devOrigin).port)

  const hosts = new Set<string>()
  for (const port of ports) {
    hosts.add(`127.0.0.1:${port}`)
    hosts.add(`localhost:${port}`)
  }
  const origins = new Set([...hosts].map((host) => `http://${host}`))

  return {
    check(req, upgrade) {
      const host = req.headers.get('host')
      if (host === null || !hosts.has(host)) return new Response('Forbidden Host', { status: 403 })

      const origin = req.headers.get('origin')
      if (origin !== null && !origins.has(origin)) return new Response('Forbidden Origin', { status: 403 })
      if (upgrade && origin === null) return new Response('Forbidden Origin', { status: 403 })
      return null
    },
  }
}
