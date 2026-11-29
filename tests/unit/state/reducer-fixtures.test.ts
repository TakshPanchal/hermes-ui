import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyEvent, seedThread } from '../../../src/state/reducer'
import type { AnyGatewayEvent } from '../../../src/gateway/protocol'
import type { Prompt, ThreadState } from '../../../src/state/types'

interface FixtureExpectation {
  name: 'turn-tools-approval' | 'clarify'
  prompt: Prompt
}

const expectations: FixtureExpectation[] = [
  {
    name: 'turn-tools-approval',
    prompt: { kind: 'approval', promptId: 'f4f80bf282d14c16a3f9dd13c49fe97a', executionGeneration: 1, choices: ['once', 'deny', 'session', 'always'], command: 'rm -rf /tmp/hermes-ui-spike-never-exists', description: 'delete in root path' },
  },
  {
    name: 'clarify',
    prompt: { kind: 'clarify', promptId: 'c688931e2e', executionGeneration: 1, choices: ['alpha (Recommended)', 'beta'], question: 'Which option would you like?', multiSelect: false },
  },
]

const approvalFixture = join(process.cwd(), 'tests/fixtures/gateway/turn-tools-approval.jsonl')
const clarifyFixture = join(process.cwd(), 'tests/fixtures/gateway/clarify.jsonl')

function eventsFor(name: FixtureExpectation['name']): AnyGatewayEvent[] {
  const fixture = name === 'turn-tools-approval' ? approvalFixture : clarifyFixture
  return readFileSync(fixture, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as AnyGatewayEvent)
}

function initialState(events: AnyGatewayEvent[]): ThreadState {
  const sessionId = events.find(event => typeof event.session_id === 'string' && event.session_id.length > 0)?.session_id
  if (sessionId === undefined) throw new Error('Fixture has no session id')
  return seedThread({
    session_id: sessionId, stored_session_id: 'fixture-stored', messages: [], message_count: 0, running: false,
    authority_epoch: 1, replay_epoch: 'fixture-epoch', last_sequence: 0, subscription_id: 'fixture-subscription', revision: 1,
    execution_generation: 0, pending: [], prompts: [], info: { desktop_protocol: 'hermes-gateway-v1' },
  })
}

describe('recorded gateway event streams', () => {
  for (const expectation of expectations) {
    it(`replays ${expectation.name} once with its prompt, completed tool, and completed assistant turn`, () => {
      const events = eventsFor(expectation.name)
      let current = initialState(events)
      const observedPrompts: Prompt[] = []
      let beforeComplete: ThreadState | undefined
      for (const [index, event] of events.entries()) {
        if (event.type === 'message.complete') beforeComplete = current
        current = applyEvent(current, event, index)
        observedPrompts.push(...current.prompts)
      }
      if (beforeComplete === undefined) throw new Error('Fixture has no message.complete event')
      const completeEvent = events.find(event => event.type === 'message.complete')
      if (completeEvent === undefined || typeof completeEvent.payload.text !== 'string') throw new Error('Fixture has no completion text')

      const assistants = current.turns.filter(turn => turn.kind === 'assistant')
      const toolIds = new Set(events.flatMap(event => event.type === 'tool.start' ? [event.payload.tool_id] : []))
      const tools = assistants.flatMap(turn => turn.parts).filter(part => part.kind === 'tool')
      const streamedText = beforeComplete.turns.flatMap(turn => turn.kind === 'assistant' ? turn.parts : []).filter(part => part.kind === 'text').map(part => part.text).join('').trim()
      const finalText = assistants.flatMap(turn => turn.parts).filter(part => part.kind === 'text').map(part => part.text).join('').trim()
      const completionText = completeEvent.payload.text.trim()
      const sequences = events.flatMap(event => event.session_id === current.sessionId && typeof event.seq === 'number' ? [event.seq] : [])
      const maxSequence = Math.max(...sequences)
      const parts = assistants.flatMap(turn => turn.parts)
      const firstTool = parts.findIndex(part => part.kind === 'tool')
      const postToolText = parts.findIndex((part, index) => index > firstTool && part.kind === 'text')

      expect(assistants).toHaveLength(1)
      expect(streamedText).toBe(completionText)
      expect(finalText).toBe(completionText)
      expect(toolIds.size).toBeGreaterThan(0)
      expect(tools).toHaveLength(toolIds.size)
      expect(tools.map(part => part.tool.status)).toEqual(Array(toolIds.size).fill('done'))
      for (const part of tools) {
        expect(part.tool.durationS).toEqual(expect.any(Number))
        expect(part.tool.resultText).toEqual(expect.any(String))
        expect(part.tool.inlineDiff).toBeNull()
      }
      expect(firstTool).toBeGreaterThanOrEqual(0)
      expect(postToolText).toBeGreaterThan(firstTool)
      expect(observedPrompts).toContainEqual(expectation.prompt)
      expect(current.prompts).toEqual([])
      expect(current.running).toBe(false)
      expect(current.lastSequence).toBe(maxSequence)
      expect(assistants.at(-1)?.status).toBe('complete')
      expect(events.reduce((state, event, index) => applyEvent(state, event, index), current)).toBe(current)
    })
  }
})

describe('recorded resume snapshot', () => {
  it('renders the user message, the tool call by name, and the reply', () => {
    const recorded = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/gateway/resume-snapshot.json'), 'utf8')) as Record<string, unknown>
    const snapshot = (recorded.result ?? recorded) as Parameters<typeof seedThread>[0]
    const turns = seedThread(snapshot).turns
    const user = turns.find(turn => turn.kind === 'user')
    expect(user?.kind === 'user' && user.text).toContain('rm -rf /tmp/hermes-ui-spike-never-exists')
    expect(user?.kind === 'user' && user.rowId).toBe(1063)
    const parts = turns.flatMap(turn => turn.kind === 'assistant' ? turn.parts : [])
    expect(parts.some(part => part.kind === 'tool' && part.tool.name === 'terminal')).toBe(true)
    expect(parts.some(part => part.kind === 'text' && part.text.trim() !== '')).toBe(true)
  })
})
