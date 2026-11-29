import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createTcpServer } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import WebSocket from 'ws'
import { afterEach, describe, expect, it } from 'vitest'
import { startFakeGateway } from '../fixtures/fake-gateway'

async function freePort(): Promise<number> {
  const server = createTcpServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  server.close()
  await once(server, 'close')
  if (address === null || typeof address === 'string') throw new Error('failed to bind ephemeral TCP port')
  return address.port
}

async function eventually(check: () => Promise<void> | void): Promise<void> {
  let last: unknown
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      await check()
      return
    } catch (error) {
      last = error
      // Process startup is externally observable; polling waits for the readiness endpoint rather than a fixed duration.
      await new Promise<void>((resolve) => setTimeout(resolve, 25))
    }
  }
  throw last
}

describe('dev proxy', () => {
  const cleanup: (() => Promise<void>)[] = []

  afterEach(async () => {
    for (const close of cleanup.splice(0).reverse()) await close()
  })

  it('proxies only accepted dev-origin HTTP and websocket traffic', async () => {
    const directory = await mkdtemp(resolve(tmpdir(), 'hermes-ui-proxy-'))
    const ticketLog = resolve(directory, 'tickets.log')
    const gateway = await startFakeGateway({ ticketLog })
    cleanup.push(gateway.close, () => rm(directory, { recursive: true, force: true }))
    await writeFile(resolve(directory, 'index.html'), '<!doctype html><title>Hermes UI</title>')
    const apiPort = await freePort()
    const vitePort = await freePort()
    const fixture = resolve('tests/fixtures/fake-hermes.ts')
    const child = spawn('bun', ['server/index.ts'], {
      env: {
        ...process.env,
        HERMES_BIN: fixture,
        HERMES_UI_PORT: String(apiPort),
        HERMES_UI_DEV_ORIGIN: `http://127.0.0.1:${vitePort}`,
        HERMES_UI_DIST: directory,
        FAKE_GATEWAY_ORIGIN: gateway.origin,
        FAKE_TICKET_LOG: ticketLog,
      },
      stdio: 'ignore',
    })
    const exited = once(child, 'exit')
    cleanup.push(async () => {
      child.kill()
      await exited
    })
    const oldPort = process.env.HERMES_UI_PORT
    process.env.HERMES_UI_PORT = String(apiPort)
    const vite = await createServer({
      configFile: resolve('vite.config.ts'),
      server: { host: '127.0.0.1', port: vitePort, strictPort: true },
    })
    cleanup.push(async () => {
      await vite.close()
      if (oldPort === undefined) delete process.env.HERMES_UI_PORT
      else process.env.HERMES_UI_PORT = oldPort
    })
    await vite.listen()
    const origin = `http://127.0.0.1:${vitePort}`
    await eventually(async () => {
      const response = await fetch(`${origin}/api/health`, { headers: { origin } })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ state: 'ready' })
    })
    const apiOrigin = `http://127.0.0.1:${apiPort}`
    for (const path of ['/..%2f..%2fetc/passwd', '/../server/index.ts']) {
      const response = await fetch(`${apiOrigin}${path}`, { headers: { origin: apiOrigin } })
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('<title>Hermes UI</title>')
    }
    expect((await fetch(`${apiOrigin}/`, { method: 'POST', headers: { origin: apiOrigin } })).status).toBe(405)
    const largeFrame = Buffer.alloc(20 * 1024 * 1024, 0x61)
    let reply: unknown
    const echoed = await new Promise<Buffer>((resolveEcho, reject) => {
      const socket = new WebSocket(`${origin.replace('http', 'ws')}/api/ws`, { headers: { origin } })
      socket.once('open', () => socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'session.list' })))
      socket.on('message', (data) => {
        const received = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(new Uint8Array(data))
        if (received.equals(largeFrame)) {
          socket.close()
          resolveEcho(received)
          return
        }
        const frame = JSON.parse(received.toString())
        if (frame.id === 1) {
          reply = frame
          socket.send(largeFrame)
        }
      })
      socket.once('error', reject)
    })
    expect(reply).toEqual({ jsonrpc: '2.0', id: 1, result: { echo: 'session.list' } })
    expect(echoed).toEqual(largeFrame)
    expect((await fetch(`${origin}/api/health`, { headers: { origin: 'http://evil.test' } })).status).toBe(403)
    await expect(new Promise<void>((resolveReject) => {
      const socket = new WebSocket(`${origin.replace('http', 'ws')}/api/ws`, { headers: { origin: 'http://evil.test' } })
      socket.once('error', () => resolveReject())
    })).resolves.toBeUndefined()
    expect(gateway.connections).toHaveLength(1)
    expect(gateway.connections[0]?.protocols).toEqual(expect.arrayContaining(['hermes-gateway-v1']))
    expect(gateway.connections[0]?.headers.origin).toBeUndefined()
    expect(await readFile(ticketLog, 'utf8')).toContain('fake-1')
  })

  it('closes with 1013 when the ticket broker cannot mint', async () => {
    const directory = await mkdtemp(resolve(tmpdir(), 'hermes-ui-proxy-'))
    const ticketLog = resolve(directory, 'tickets.log')
    const gateway = await startFakeGateway({ ticketLog })
    cleanup.push(gateway.close, () => rm(directory, { recursive: true, force: true }))
    await writeFile(resolve(directory, 'index.html'), '<!doctype html><title>Hermes UI</title>')
    const apiPort = await freePort()
    const fixture = resolve('tests/fixtures/fake-hermes.ts')
    const child = spawn('bun', ['server/index.ts'], {
      env: {
        ...process.env,
        HERMES_BIN: fixture,
        HERMES_UI_PORT: String(apiPort),
        HERMES_UI_DIST: directory,
        FAKE_GATEWAY_ORIGIN: gateway.origin,
        FAKE_TICKET_LOG: ticketLog,
        FAKE_TICKET_UNAVAILABLE: '1',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString() })
    const exited = once(child, 'exit')
    cleanup.push(async () => {
      child.kill()
      await exited
    })
    const origin = `http://127.0.0.1:${apiPort}`
    await eventually(async () => {
      const response = await fetch(`${origin}/api/health`, { headers: { origin } })
      expect(await response.json()).toMatchObject({ state: 'ready' })
    })
    const closeCode = await new Promise<number>((resolveClose, reject) => {
      const socket = new WebSocket(`${origin.replace('http', 'ws')}/api/ws`, { headers: { origin } })
      socket.once('close', resolveClose)
      socket.once('error', reject)
    })
    expect(closeCode).toBe(1013)
    await eventually(() => expect(stderr).toContain('ticket_unavailable'))
    expect(stderr).not.toContain('fake-1')
  })
})
