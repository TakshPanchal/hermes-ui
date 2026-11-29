import { describe, expect, it } from 'vitest'
import { createGuard } from '../../../server/guard'

const production = createGuard({ port: 5180, devOrigin: null })
const request = (headers: Record<string, string>, path = '/api/health') => new Request(`http://127.0.0.1:5180${path}`, { headers })

describe('createGuard', () => {
  it('accepts both loopback host spellings and HTTP without Origin', () => {
    expect(production.check(request({ host: '127.0.0.1:5180' }), false)).toBeNull()
    expect(production.check(request({ host: 'localhost:5180', origin: 'http://localhost:5180' }), false)).toBeNull()
  })

  it('rejects foreign and missing authority values', async () => {
    await expect(production.check(request({ host: 'evil.test', origin: 'http://127.0.0.1:5180' }), false)?.text()).resolves.toBe('Forbidden Host')
    await expect(production.check(request({ host: '127.0.0.1:5180', origin: 'http://evil.test' }), false)?.text()).resolves.toBe('Forbidden Origin')
    await expect(production.check(request({ host: '127.0.0.1:5180' }), true)?.text()).resolves.toBe('Forbidden Origin')
  })

  it('allows the dev port only when configured', () => {
    const dev = createGuard({ port: 5180, devOrigin: 'http://127.0.0.1:5173' })
    expect(dev.check(request({ host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' }), true)).toBeNull()
    expect(production.check(request({ host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' }), true)?.status).toBe(403)
  })
})
