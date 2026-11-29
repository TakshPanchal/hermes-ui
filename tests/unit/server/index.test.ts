import { afterEach, describe, expect, it, vi } from 'vitest'
import { SECURITY_HEADERS, startServer } from '../../../server/index'


afterEach(() => vi.unstubAllGlobals())
describe('server security headers', () => {
  it('sets a restrictive CSP and browser hardening headers', () => {
    expect(SECURITY_HEADERS).toEqual({
      'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    })
  })

  it('attaches those headers to served API responses', async () => {
    let handler: ((request: Request) => Response | Promise<Response | undefined> | undefined) | undefined
    vi.stubGlobal('Bun', {
      serve(options: { fetch: (request: Request) => Response | Promise<Response | undefined> | undefined }) {
        handler = options.fetch
        return { port: 5180, stop() {} }
      },
    })
    const running = startServer({
      port: 5180,
      devOrigin: null,
      hermesBin: 'hermes',
      distDir: process.cwd(),
    }, {
      supervisor: {
        start() {},
        stop() {},
        health() { return { state: 'ready' } },
        async mint() { return { ticket: 'fixture', apiOrigin: 'http://127.0.0.1:1' } },
      },
    })

    const response = await handler?.(new Request('http://127.0.0.1:5180/api/health'))
    expect(response?.headers.get('content-security-policy')).toBe(SECURITY_HEADERS['content-security-policy'])
    expect(response?.headers.get('x-frame-options')).toBe('DENY')
    await running.stop()
  })
})
