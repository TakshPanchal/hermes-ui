import { render, screen } from '@solidjs/testing-library'
import type { Health } from '../../../shared/health'
import { describe, expect, it } from 'vitest'
import { FullPage, ReconnectBar } from '../../../src/ui/FullPage'

describe('FullPage', () => {
  it('shows the supplied starting detail and failed terminal instruction', () => {
    const first = render(() => <FullPage screen="starting" health={{ state: 'starting', detail: 'Hermes is updating' }} />)
    expect(screen.getByText('Starting Hermes…')).toBeTruthy()
    expect(screen.getByText('Hermes is updating')).toBeTruthy()
    first.unmount()
    render(() => <FullPage screen="failed" health={{ state: 'failed', detail: 'timed out' }} />)
    expect(screen.getByText("Hermes couldn't start: timed out")).toBeTruthy()
    expect(screen.getByText('Run `hermes gateway ensure` in a terminal to see the same result.')).toBeTruthy()
  })

  it('explains a protocol mismatch using found and expected values', () => {
    render(() => <FullPage screen="incompatible" health={{ state: 'incompatible', found: { protocol: 2, runtimeProtocol: 3, capabilities: ['old'] }, expected: { protocol: 1, runtimeProtocol: 1, capabilities: ['event-replay-v1'] } }} />)
    expect(screen.getByText('This Hermes version speaks a different gateway protocol.')).toBeTruthy()
    expect(screen.getByText('Found protocol 2 / runtime 3; expected protocol 1 / runtime 1.')).toBeTruthy()
  })
})

describe('ReconnectBar', () => {
  const cases: ReadonlyArray<[string, Health | null, 'ready' | 'reconnecting', string]> = [
    ['ready', { state: 'starting', detail: 'Hermes is updating' }, 'ready', ''],
    ['reconnecting', null, 'reconnecting', 'Reconnecting…'],
    ['starting', { state: 'starting', detail: 'Hermes is updating' }, 'reconnecting', 'Starting Hermes… Hermes is updating'],
    ['failed', { state: 'failed', detail: 'timed out' }, 'reconnecting', "Hermes couldn't start: timed out"],
    ['no-cli', { state: 'no-cli' }, 'reconnecting', "Can't find the `hermes` command. Set `HERMES_BIN` and restart Hermes UI."],
    ['incompatible', { state: 'incompatible', found: { protocol: 2, runtimeProtocol: 3, capabilities: [] }, expected: { protocol: 1, runtimeProtocol: 1, capabilities: [] } }, 'reconnecting', 'This Hermes version speaks a different gateway protocol.'],
  ]
  it.each(cases)('shows compact text for %s', (_state, health, status, text) => {
    const view = render(() => <ReconnectBar status={status} health={health} />)
    expect(view.container.textContent).toBe(text)
  })
})
