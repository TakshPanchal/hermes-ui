import { describe, expect, it } from 'vitest'
import { readConfig } from '../../../server/config'

describe('readConfig', () => {
  it('reads defaults and normalizes a permitted dev origin', () => {
    expect(readConfig({})).toMatchObject({ port: 5180, devOrigin: null, hermesBin: 'hermes' })
    expect(readConfig({ HERMES_UI_PORT: '5181', HERMES_UI_DEV_ORIGIN: 'http://localhost:5173/' })).toMatchObject({
      port: 5181,
      devOrigin: 'http://localhost:5173',
    })
  })

  it('rejects non-decimal ports and treats an empty dev origin as unset', () => {
    expect(() => readConfig({ HERMES_UI_PORT: '0' })).toThrow('HERMES_UI_PORT must be an integer from 1 to 65535')
    expect(() => readConfig({ HERMES_UI_PORT: '1.5' })).toThrow('HERMES_UI_PORT must be an integer from 1 to 65535')
    expect(() => readConfig({ HERMES_UI_PORT: '0x1F90' })).toThrow('HERMES_UI_PORT must be an integer from 1 to 65535')
    expect(() => readConfig({ HERMES_UI_PORT: '1e3' })).toThrow('HERMES_UI_PORT must be an integer from 1 to 65535')
    expect(readConfig({ HERMES_UI_DEV_ORIGIN: '' }).devOrigin).toBeNull()
    expect(() => readConfig({ HERMES_UI_DEV_ORIGIN: 'https://127.0.0.1:5173' })).toThrow('HERMES_UI_DEV_ORIGIN must be a loopback http:// origin, got https://127.0.0.1:5173')
    expect(() => readConfig({ HERMES_UI_DEV_ORIGIN: 'http://evil.test:5173' })).toThrow('HERMES_UI_DEV_ORIGIN must be a loopback http:// origin, got http://evil.test:5173')
    expect(() => readConfig({ HERMES_UI_DEV_ORIGIN: 'http://127.0.0.1:5173/app' })).toThrow('HERMES_UI_DEV_ORIGIN must be a loopback http:// origin, got http://127.0.0.1:5173/app')
  })
})
