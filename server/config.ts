import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface ServerConfig {
  port: number
  devOrigin: string | null
  hermesBin: string
  distDir: string
}

const defaultDistDir = resolve(dirname(fileURLToPath(import.meta.url)), '../dist')

export function readConfig(env: Record<string, string | undefined>): ServerConfig {
  const rawPort = env.HERMES_UI_PORT ?? '5180'
  const port = /^\d+$/.test(rawPort) ? Number(rawPort) : Number.NaN
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('HERMES_UI_PORT must be an integer from 1 to 65535')
  }

  const value = env.HERMES_UI_DEV_ORIGIN || undefined
  let devOrigin: string | null = null
  if (value !== undefined) {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      throw new Error(`HERMES_UI_DEV_ORIGIN must be a loopback http:// origin, got ${value}`)
    }
    if (
      url.protocol !== 'http:' ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.port === '' ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error(`HERMES_UI_DEV_ORIGIN must be a loopback http:// origin, got ${value}`)
    }
    devOrigin = url.origin
  }

  return {
    port,
    devOrigin,
    hermesBin: env.HERMES_BIN ?? 'hermes',
    distDir: env.HERMES_UI_DIST ?? defaultDistDir,
  }
}
