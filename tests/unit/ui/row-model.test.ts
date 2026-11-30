import { describe, expect, it } from 'vitest'
import { rowModel } from '../../../src/ui/sidebar/row-model'

const row = {
  session_id: 's1', id: 's1', title: 'Thread', source: null, started_at: 0,
  message_count: 1, running: false, model: 'gpt', last_active_at: 100,
}

const idleThread = {
  sessionId: 's1', storedId: 's1', subscriptionId: null, revision: 0,
  executionGeneration: 0, replayEpoch: '', lastSequence: 0, title: null,
  cwd: null, model: null, provider: null, reasoningEffort: null, turns: [],
  running: false, prompts: [], error: null, unread: false, outbox: [],
}

describe('rowModel', () => {
  it('prioritizes a pending prompt and gives the first row a shortcut', () => {
    expect(rowModel({
      row,
      thread: { ...idleThread, prompts: [{ kind: 'approval', promptId: 'p', executionGeneration: 0, choices: ['once'], command: 'rm -rf dist', description: null }] },
      liveRunning: false, liveWaiting: false, unreadAway: false, index: 0, nowMs: 100_000, isMac: true,
    })).toEqual({ glyph: 'needs-you', age: 'now', detail: 'needs approval · rm -rf dist', shortcut: '⌘1', canDelete: true })
  })

  it('uses the live state before unread and disables deletion', () => {
    expect(rowModel({ row, thread: undefined, liveRunning: true, liveWaiting: false, unreadAway: true, index: 9, nowMs: 100_000, isMac: false }))
      .toEqual({ glyph: 'working', age: 'now', detail: 'working…', shortcut: null, canDelete: false })
  })

  it('gives no shortcut to rows outside the ⌘1–9 order', () => {
    expect(rowModel({ row, thread: undefined, liveRunning: false, liveWaiting: false, unreadAway: false, index: -1, nowMs: 100_000, isMac: true }).shortcut).toBeNull()
  })

  it('uses an attached idle thread over a stale live running row', () => {
    expect(rowModel({
      row,
      thread: idleThread,
      liveRunning: true,
      liveWaiting: false,
      unreadAway: false,
      index: 0,
      nowMs: 100_000,
      isMac: false,
    })).toEqual({ glyph: 'none', age: 'now', detail: 'gpt · now', shortcut: 'Ctrl+1', canDelete: true })
  })

  it('shows errors before unread and unread when there is no error', () => {
    expect(rowModel({ row, thread: { ...idleThread, error: 'failed', unread: true }, liveRunning: false, liveWaiting: false, unreadAway: false, index: 0, nowMs: 100_000, isMac: false }).glyph).toBe('error')
    expect(rowModel({ row, thread: { ...idleThread, unread: true }, liveRunning: false, liveWaiting: false, unreadAway: false, index: 0, nowMs: 100_000, isMac: false }).glyph).toBe('unread')
    expect(rowModel({ row, thread: undefined, liveRunning: false, liveWaiting: false, unreadAway: true, index: 0, nowMs: 100_000, isMac: false }).glyph).toBe('unread')
  })

  it('flags a thread the gateway reports waiting even when it is not open here', () => {
    expect(rowModel({ row, thread: undefined, liveRunning: true, liveWaiting: true, unreadAway: false, index: 0, nowMs: 100_000, isMac: false }).glyph).toBe('needs-you')
  })
})
