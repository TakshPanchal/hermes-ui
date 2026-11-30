import { describe, expect, it } from 'vitest'
import { addUserTurn, adoptResume, applyEvent, liveStatusText, promptFromCanonical, seedThread, threadStatus, turnsFromMessages } from '../../../src/state/reducer'
import type { AnyGatewayEvent } from '../../../src/gateway/protocol'
import type { ThreadState } from '../../../src/state/types'

function state(): ThreadState {
  return seedThread({
    session_id: 's1', stored_session_id: 'stored-1', messages: [], message_count: 0, running: false,
    authority_epoch: 1, replay_epoch: 'epoch', last_sequence: 0, subscription_id: 'sub-1', revision: 2,
    execution_generation: 3, pending: [], prompts: [],
    info: { desktop_protocol: 'hermes-gateway-v1', title: 'Initial', cwd: '/work', model: 'm', provider: 'p', reasoning_effort: 'low' },
  })
}

function event(type: string, payload: Record<string, unknown>, seq: number, extra: Record<string, unknown> = {}): AnyGatewayEvent {
  return { type, payload, session_id: 's1', seq, ...extra } as AnyGatewayEvent
}

describe('thread reducer', () => {
  it('seeds transcript messages and canonical prompts', () => {
    expect(turnsFromMessages([
      { role: 'user', text: 'hello' },
      { role: 'assistant', text: 'hi', reasoning: 'brief' },
      { role: 'tool', tool_call_id: 'tool-1', name: 'shell', args: { command: 'pwd' }, content: 'done' },
    ])).toMatchObject([{ kind: 'user', text: 'hello' }, { kind: 'assistant', reasoning: 'brief', parts: [{ kind: 'text', text: 'hi' }, { kind: 'tool', tool: { id: 'tool-1', name: 'shell', status: 'done' } }] }])
    expect(promptFromCanonical({ kind: 'approval', prompt_id: 'p1', execution_generation: 4, choices: ['once'], command: 'ls' })).toEqual({ kind: 'approval', promptId: 'p1', executionGeneration: 4, choices: ['once'], command: 'ls', description: null })
  })

  it('reads raw stored rows, skips rows nobody typed, and records where a fork of each message ends', () => {
    const turns = turnsFromMessages([
      { role: 'user', content: 'first', row_id: 10 },
      { role: 'assistant', content: '', reasoning: 'plan', row_id: 11, tool_calls: [{ id: 't1' }] },
      { role: 'tool', content: 'ok', tool_call_id: 't1', tool_name: 'terminal', row_id: 12 },
      { role: 'assistant', content: 'done', row_id: 13 },
      { role: 'session_meta', content: null, row_id: 14 },
      { role: 'assistant', content: '', display_kind: 'hidden', row_id: 15 },
      { role: 'user', content: 'batch finished', display_kind: 'internal_notification', row_id: 16 },
      { role: 'user', content: 'second', row_id: 17 },
    ])
    expect(turns).toMatchObject([
      { kind: 'user', text: 'first', rowId: 10, forkRowId: null },
      { kind: 'assistant', reasoning: 'plan', parts: [{ kind: 'tool', tool: { id: 't1', name: 'terminal', resultText: 'ok' } }, { kind: 'text', text: 'done' }] },
      { kind: 'user', text: 'second', rowId: 17, forkRowId: 16 },
    ])
    expect(turns).toHaveLength(3)
  })

  it('prefers the display projection of a snapshot and finds fork points in the stored rows', () => {
    const seeded = seedThread({
      session_id: 's1', stored_session_id: 's1', message_count: 3, running: false, authority_epoch: 1, replay_epoch: 'e', last_sequence: 0,
      subscription_id: 'sub', revision: 1, execution_generation: 0, pending: [], prompts: [], info: { desktop_protocol: 'hermes-gateway-v1' },
      messages: [{ role: 'user', content: 'raw one', row_id: 1 }, { role: 'assistant', content: 'raw reply', row_id: 2 }, { role: 'tool', content: '{}', row_id: 3 }, { role: 'user', content: 'raw two', row_id: 4 }],
      display_messages: [{ role: 'user', text: 'one', row_id: 1 }, { role: 'assistant', text: 'reply', row_id: 2 }, { role: 'tool', name: 'terminal', context: 'ls', args: { command: 'ls' }, tool_call_id: 't' }, { role: 'user', text: 'two', row_id: 4 }],
    })
    expect(seeded.turns).toMatchObject([
      { kind: 'user', text: 'one', rowId: 1, forkRowId: null },
      { kind: 'assistant', parts: [{ kind: 'text', text: 'reply' }, { kind: 'tool', tool: { name: 'terminal', context: 'ls', args: { command: 'ls' } } }] },
      { kind: 'user', text: 'two', rowId: 4, forkRowId: 3 },
    ])
  })

  it('takes the result of a display tool row from the stored row with the same tool_call_id', () => {
    const stored = [
      { role: 'assistant', content: '', row_id: 1, tool_calls: [{ id: 't1' }, { id: 't2' }, { id: 't3' }] },
      { role: 'tool', content: 'file.txt', tool_call_id: 't1', tool_name: 'terminal', row_id: 2 },
      { role: 'tool', content: 'raw three', tool_call_id: 't3', tool_name: 'terminal', row_id: 3 },
      { role: 'tool', content: { not: 'text' }, tool_call_id: 't4', tool_name: 'terminal', row_id: 4 },
      { role: 'assistant', content: 'not a result', tool_call_id: 't5', row_id: 5 },
    ]
    const turns = turnsFromMessages([
      { role: 'tool', name: 'terminal', context: 'ls', args: { command: 'ls' }, tool_call_id: 't1' },
      { role: 'tool', name: 'terminal', context: 'pwd', args: { command: 'pwd' }, tool_call_id: 't2' },
      { role: 'tool', name: 'terminal', tool_call_id: 't3', text: 'display three' },
      { role: 'tool', name: 'terminal', tool_call_id: 't4' },
      { role: 'tool', name: 'terminal', tool_call_id: 't5' },
      { role: 'tool', name: 'terminal' },
    ], stored)
    expect(turns).toMatchObject([{ kind: 'assistant', parts: [
      { kind: 'tool', tool: { id: 't1', name: 'terminal', context: 'ls', args: { command: 'ls' }, resultText: 'file.txt' } },
      { kind: 'tool', tool: { id: 't2', context: 'pwd', resultText: null } },
      { kind: 'tool', tool: { id: 't3', resultText: 'display three' } },
      { kind: 'tool', tool: { id: 't4', resultText: null } },
      { kind: 'tool', tool: { id: 't5', resultText: null } },
      { kind: 'tool', tool: { resultText: null } },
    ] }])
  })

  it('keeps transcript turns when adopting a resume and appends optimistic user turns', () => {
    const withUser = addUserTurn(state(), { kind: 'user', id: 'u1', text: 'queued', images: [], submissionId: 'submit-1' })
    const resumed = adoptResume(withUser, {
      session_id: 's1', stored_session_id: 'other-stored', messages: [{ role: 'assistant', text: 'must not replace' }], messages_omitted: true,
      message_count: 1, running: true, authority_epoch: 2, replay_epoch: 'next-epoch', last_sequence: 8,
      subscription_id: 'sub-2', revision: 4, execution_generation: 5, pending: [],
      prompts: [{ kind: 'clarify', prompt_id: 'c1', execution_generation: 5, choices: ['yes'], question: 'Continue?' }],
      info: { desktop_protocol: 'hermes-gateway-v1', title: 'Resumed', cwd: '/next', model: 'm2', provider: 'p2', reasoning_effort: 'high' },
    })

    expect(resumed.turns).toEqual(withUser.turns)
    expect(resumed).toMatchObject({ subscriptionId: 'sub-2', revision: 4, executionGeneration: 5, replayEpoch: 'next-epoch', lastSequence: 8, running: true, title: 'Resumed', cwd: '/next', model: 'm2', provider: 'p2', reasoningEffort: 'high' })
    expect(resumed.prompts).toEqual([{ kind: 'clarify', promptId: 'c1', executionGeneration: 5, choices: ['yes'], question: 'Continue?', multiSelect: false }])
  })

  it('handles starts, duplicate-safe deltas, reasoning, and completion', () => {
    let next = applyEvent(state(), event('message.start', { turn_id: 'turn-1' }, 1), 100)
    next = applyEvent(next, event('message.delta', { turn_id: 'turn-1', segment: 0, offset: 0, text: 'hello' }, 2), 101)
    next = applyEvent(next, event('message.delta', { turn_id: 'turn-1', segment: 0, offset: 2, text: 'llo' }, 3), 102)
    next = applyEvent(next, event('reasoning.delta', { text: 'think' }, 4), 103)
    next = applyEvent(next, event('thinking.delta', { text: ' more' }, 5), 104)
    next = applyEvent(next, event('reasoning.available', { text: 'ignored' }, 6), 105)
    next = applyEvent(next, event('message.complete', { status: 'complete', text: 'final', reasoning: 'also ignored' }, 7), 106)
    const turn = next.turns.at(-1)
    expect(turn).toMatchObject({ kind: 'assistant', status: 'complete', reasoning: 'think more', parts: [{ kind: 'text', text: 'hello' }] })
    expect(next.running).toBe(false)
    expect(next.lastSequence).toBe(7)
  })

  it('completes the streaming assistant before a queued user turn', () => {
    let next = applyEvent(state(), event('message.start', {}, 1), 1)
    next = applyEvent(next, event('message.delta', { turn_id: 'turn-1', segment: 0, offset: 0, text: 'pong' }, 2), 2)
    next = addUserTurn(next, { kind: 'user', id: 'user-2', text: 'Run the terminal command', images: [], submissionId: 'submission-2' })
    next = applyEvent(next, event('message.complete', { status: 'complete', text: 'pong' }, 3), 3)

    expect(next.turns).toEqual([
      expect.objectContaining({ kind: 'assistant', status: 'complete', parts: [{ kind: 'text', text: 'pong' }] }),
      { kind: 'user', id: 'user-2', text: 'Run the terminal command', images: [], submissionId: 'submission-2' },
    ])
  })

  it('starts a new assistant when a completed answer is followed by a user turn', () => {
    const completed = applyEvent(state(), event('message.complete', { status: 'complete', text: 'first' }, 1), 1)
    const queued = addUserTurn(completed, { kind: 'user', id: 'user-2', text: 'second', images: [], submissionId: 'submission-2' })

    const withTool = applyEvent(queued, event('tool.start', { tool_id: 't2', name: 'shell' }, 2), 2)
    const withReasoning = applyEvent(queued, event('reasoning.delta', { text: 'thinking' }, 2), 2)
    const withCompletion = applyEvent(queued, event('message.complete', { status: 'complete', text: 'second answer' }, 2), 2)

    expect(withTool.turns).toHaveLength(3)
    expect(withTool.turns.at(-1)).toMatchObject({ kind: 'assistant', parts: [{ kind: 'tool', tool: { id: 't2' } }] })
    expect(withReasoning.turns).toHaveLength(3)
    expect(withReasoning.turns.at(-1)).toMatchObject({ kind: 'assistant', reasoning: 'thinking' })
    expect(withCompletion.turns).toHaveLength(3)
    expect(withCompletion.turns.at(-1)).toMatchObject({ kind: 'assistant', status: 'complete', parts: [{ kind: 'text', text: 'second answer' }] })
  })

  it('closes a streaming assistant when an error event arrives', () => {
    const streaming = applyEvent(state(), event('message.start', { turn_id: 'turn-1' }, 1), 1)
    const next = applyEvent(streaming, event('error', { message: 'session failed' }, 2), 2)

    expect(next.turns.at(-1)).toMatchObject({ kind: 'assistant', status: 'error', error: { message: 'session failed', recoverable: false } })
  })

  it('starts a new assistant for an empty start after a queued user turn', () => {
    let next = applyEvent(state(), event('message.start', {}, 1), 1)
    next = addUserTurn(next, { kind: 'user', id: 'user-2', text: 'second', images: [], submissionId: 'submission-2' })
    next = applyEvent(next, event('message.start', {}, 2), 2)

    expect(next.turns).toHaveLength(3)
    expect(next.turns.at(-1)).toMatchObject({ kind: 'assistant', status: 'streaming' })
  })

  it('appends only the unseen suffix of a partially overlapping delta', () => {
    let next = applyEvent(state(), event('message.start', { turn_id: 'turn-1' }, 1), 1)
    next = applyEvent(next, event('message.delta', { segment: 0, offset: 0, text: 'abcdef' }, 2), 2)
    next = applyEvent(next, event('message.delta', { segment: 0, offset: 3, text: 'defghi' }, 3), 3)

    expect(next.turns.at(-1)).toMatchObject({ kind: 'assistant', parts: [{ kind: 'text', text: 'abcdefghi' }] })
  })

  it('adds completion text when no deltas arrived', () => {
    const next = applyEvent(state(), event('message.complete', { status: 'complete', text: 'final answer' }, 1), 1)

    expect(next.turns.at(-1)).toMatchObject({ kind: 'assistant', status: 'complete', parts: [{ kind: 'text', text: 'final answer' }] })
  })

  it('keeps an interrupted completion status', () => {
    const next = applyEvent(state(), event('message.complete', { status: 'interrupted' }, 1), 1)

    expect(next.turns.at(-1)).toMatchObject({ kind: 'assistant', status: 'interrupted' })
    expect(next.running).toBe(false)
  })

  it('creates a done tool when completion arrives without a start', () => {
    const next = applyEvent(state(), event('tool.complete', { tool_id: 'orphan', name: 'shell', duration_s: 2, result: 'done', inline_diff: null }, 1), 1)

    expect(next.turns.at(-1)).toMatchObject({ kind: 'assistant', parts: [{ kind: 'tool', tool: { id: 'orphan', name: 'shell', status: 'done', durationS: 2, resultText: 'done', inlineDiff: null } }] })
  })

  it('handles generating, start, progress, and completion for tools', () => {
    let next = applyEvent(state(), event('tool.generating', { name: 'shell' }, 1), 1)
    expect(liveStatusText(next)).toBe('preparing shell…')
    next = applyEvent(next, event('tool.start', { tool_id: 't1', name: 'shell', context: 'repo', args: { command: 'pwd' }, args_text: '{"command":"pwd"}' }, 2), 2)
    next = applyEvent(next, event('tool.progress', { tool_id: 't1', name: 'shell', progress: 2, total: 3, message: 'running' }, 3), 3)
    next = applyEvent(next, event('tool.complete', { tool_id: 't1', name: 'shell', duration_s: 1.5, summary: 'ok', result: '/work', inline_diff: '', args: { command: 'pwd' } }, 4), 4)
    expect(next.turns.at(-1)).toMatchObject({ kind: 'assistant', parts: [{ kind: 'tool', tool: { id: 't1', status: 'done', durationS: 1.5, resultText: '/work', progress: { progress: 2, total: 3, message: 'running' } } }] })
  })

  it('handles complete errors, prompt request and settlement, session errors, and title changes', () => {
    let next = applyEvent(state(), event('message.complete', { error: 'provider failed', recoverable: true }, 1), 1)
    expect(threadStatus(next)).toBe('error')
    next = applyEvent(next, event('approval.request', { prompt_id: 'a1', execution_generation: 5, choices: ['once'], command: 'rm' }, 2), 2)
    next = applyEvent(next, event('clarify.request', { prompt_id: 'c1', choices: ['yes'], question: 'continue?', multi_select: true }, 3, { execution_generation: 6 }), 3)
    expect(threadStatus(next)).toBe('needs-you')
    expect(liveStatusText(next)).toBe('needs approval · rm')
    next = applyEvent(next, event('approval.settled', { prompt_id: 'a1' }, 4), 4)
    next = applyEvent(next, event('approval.cancelled', { request_ids: [] }, 5), 5)
    next = applyEvent(next, event('error', { message: 'session failed' }, 6), 6)
    next = applyEvent(next, event('session.title', { title: 'Renamed' }, 7), 7)
    expect(next.prompts).toEqual([{ kind: 'clarify', promptId: 'c1', executionGeneration: 6, choices: ['yes'], question: 'continue?', multiSelect: true }])
    expect(next.error).toBe('session failed')
    expect(next.title).toBe('Renamed')
  })

  it('cancels only the approval ids named by a non-empty cancellation', () => {
    let next = applyEvent(state(), event('approval.request', { prompt_id: 'a1', choices: ['once'] }, 1), 1)
    next = applyEvent(next, event('approval.request', { prompt_id: 'a2', choices: ['deny'] }, 2), 2)
    next = applyEvent(next, event('approval.cancelled', { request_ids: ['a1'] }, 3), 3)

    expect(next.prompts).toEqual([{ kind: 'approval', promptId: 'a2', executionGeneration: 3, choices: ['deny'], command: null, description: null }])
  })

  it('ignores mismatched and already-applied events while retaining generation bookkeeping for new events', () => {
    const initial = state()
    const mismatch = applyEvent(initial, { ...event('message.start', {}, 1), session_id: 'other' }, 1)
    expect(mismatch).toBe(initial)
    const applied = applyEvent(initial, event('message.start', {}, 1, { execution_generation: 9 }), 1)
    expect(applyEvent(applied, event('message.start', {}, 1), 2)).toBe(applied)
    expect(applied.executionGeneration).toBe(9)
  })
})