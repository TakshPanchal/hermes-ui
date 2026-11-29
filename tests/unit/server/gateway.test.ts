import { describe, expect, it, vi } from 'vitest'
import { createGatewayStarter, outcomeForExit, outcomeForSpawnError } from '../../../server/gateway'

describe('gateway outcomes', () => {
  it.each([
    [0, '{}', { kind: 'ready' }],
    [2, '{}', { kind: 'fatal', health: { state: 'failed', detail: 'hermes gateway ensure rejected its arguments (exit 2)' } }],
    [3, '{"detail":"too old"}', { kind: 'fatal', health: { state: 'incompatible', detail: 'too old' } }],
    [6, '{}', { kind: 'retry', health: { state: 'starting', detail: 'Hermes is updating' } }],
    [6, '{"state":"draining","detail":null}', { kind: 'retry', health: { state: 'starting', detail: 'Hermes gateway is restarting' } }],
    [4, '{"reason_code":"profile_mismatch","detail":"wrong home"}', { kind: 'retry', health: { state: 'failed', reasonCode: 'profile_mismatch', detail: 'wrong home' } }],
    [99, '{}', { kind: 'retry', health: { state: 'failed', detail: 'hermes gateway ensure exited with 99' } }],
  ] as const)('maps exit %s', (code, stdout, expected) => {
    expect(outcomeForExit(code, stdout)).toEqual(expected)
  })

  it('maps spawn errors', () => {
    const missing = Object.assign(new Error('missing'), { code: 'ENOENT' })
    expect(outcomeForSpawnError(missing, '/opt/hermes')).toEqual({ kind: 'fatal', health: { state: 'no-cli', detail: "Can't find the hermes command (HERMES_BIN=/opt/hermes)" } })
    expect(outcomeForSpawnError(new Error('permission denied'), '/opt/hermes')).toEqual({ kind: 'retry', health: { state: 'failed', detail: 'permission denied' } })
  })

  it('runs ensure once for concurrent callers with exact arguments', async () => {
    const run = vi.fn(async () => ({ code: 0, stdout: '{"state":"ready"}', stderr: '' }))
    const starter = createGatewayStarter({ hermesBin: '/fake/hermes', env: { HERMES_HOME: '/tmp/home' }, run })
    await expect(Promise.all([starter.ensure(), starter.ensure()])).resolves.toEqual([{ kind: 'ready' }, { kind: 'ready' }])
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith('/fake/hermes', ['gateway', 'ensure', '--json', '--timeout', '60'], { HERMES_HOME: '/tmp/home' })
  })
})
