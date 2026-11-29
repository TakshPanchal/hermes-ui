import { spawn } from 'node:child_process'
import type { Health } from '../shared/health'

export const ENSURE_ARGS = ['gateway', 'ensure', '--json', '--timeout', '60'] as const

export interface CommandResult {
  code: number
  stdout: string
  stderr: string
}

export type RunCommand = (bin: string, args: readonly string[], env: Record<string, string | undefined>) => Promise<CommandResult>

export const runCommand: RunCommand = (bin, args, env) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString() })
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString() })
  child.once('error', reject)
  child.once('close', (code) => resolve({ code: code ?? 1, stdout, stderr }))
})

export type EnsureOutcome =
  | { kind: 'ready' }
  | { kind: 'retry'; health: Health }
  | { kind: 'fatal'; health: Health }

function payload(stdout: string): { detail?: string; reason_code?: string; state?: string } {
  try {
    const value: unknown = JSON.parse(stdout)
    if (typeof value === 'object' && value !== null) {
      const record = value as Record<string, unknown>
      return {
        detail: typeof record.detail === 'string' ? record.detail : undefined,
        reason_code: typeof record.reason_code === 'string' ? record.reason_code : undefined,
        state: typeof record.state === 'string' ? record.state : undefined,
      }
    }
  } catch {
    // Ignore malformed JSON and use generic fallback details.
  }
  return {}
}

export function outcomeForExit(code: number, stdout: string): EnsureOutcome {
  if (code === 0) return { kind: 'ready' }
  const result = payload(stdout)
  if (code === 2) return { kind: 'fatal', health: { state: 'failed', detail: 'hermes gateway ensure rejected its arguments (exit 2)' } }
  if (code === 3) return { kind: 'fatal', health: { state: 'incompatible', detail: result.detail ?? 'Hermes reports an incompatible gateway (exit 3)' } }
  if (code === 6) return { kind: 'retry', health: { state: 'starting', detail: result.detail || (result.state === 'draining' ? 'Hermes gateway is restarting' : 'Hermes is updating') } }
  const detail = result.detail ?? `hermes gateway ensure exited with ${code}`
  return {
    kind: 'retry',
    health: {
      state: 'failed',
      ...(result.reason_code === undefined ? {} : { reasonCode: result.reason_code }),
      detail,
    },
  }
}

export function outcomeForSpawnError(err: unknown, bin: string): EnsureOutcome {
  const error = err instanceof Error ? err : new Error(String(err))
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
    return { kind: 'fatal', health: { state: 'no-cli', detail: `Can't find the hermes command (HERMES_BIN=${bin})` } }
  }
  return { kind: 'retry', health: { state: 'failed', detail: error.message } }
}

export interface GatewayStarter {
  ensure(): Promise<EnsureOutcome>
}

export function createGatewayStarter(opts: { hermesBin: string; env?: Record<string, string | undefined>; run?: RunCommand }): GatewayStarter {
  const run = opts.run ?? runCommand
  const env = opts.env ?? process.env
  let current: Promise<EnsureOutcome> | null = null
  return {
    ensure() {
      if (current === null) {
        current = run(opts.hermesBin, ENSURE_ARGS, env).then(
          ({ code, stdout }) => outcomeForExit(code, stdout),
          (error) => outcomeForSpawnError(error, opts.hermesBin),
        ).finally(() => { current = null })
      }
      return current
    },
  }
}
