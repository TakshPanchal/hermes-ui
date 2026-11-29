import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThreadState } from '../../../src/state/types'

vi.mock('../../../src/app-context', () => ({ useApp: () => ({ threads: { respondApproval: vi.fn(), respondClarify: vi.fn() } }) }))
vi.mock('../../../src/ui/toasts', () => ({ toasts: { error: vi.fn() } }))
import { PromptCards } from '../../../src/ui/prompts/PromptCards'

const thread: ThreadState = {
  sessionId: 's1', storedId: 's1', subscriptionId: null, revision: 0, executionGeneration: 0, replayEpoch: '', lastSequence: 0,
  title: null, cwd: null, model: null, provider: null, reasoningEffort: null, turns: [], running: false,
  prompts: [{ kind: 'approval', promptId: 'p1', executionGeneration: 2, choices: ['once'], command: null, description: null }],
  error: null, unread: false, outbox: [],
}

afterEach(cleanup)

describe('PromptCards', () => {
  it('focuses a newly rendered card when the body has focus', () => {
    document.body.focus()
    const screen = render(() => <PromptCards thread={thread} />)
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Approval required' }))
  })

  it('keeps focus in another input when a card appears', () => {
    const outside = document.body.appendChild(document.createElement('input'))
    outside.focus()
    render(() => <PromptCards thread={thread} />)
    expect(document.activeElement).toBe(outside)
  })

  it('focuses a card from an empty composer but leaves a drafted composer focused', () => {
    const composer = document.body.appendChild(document.createElement('textarea'))
    composer.dataset.composerInput = ''
    composer.focus()
    const first = render(() => <PromptCards thread={thread} />)
    expect(document.activeElement).toBe(first.getByRole('group', { name: 'Approval required' }))
    first.unmount()

    composer.value = 'draft'
    composer.focus()
    render(() => <PromptCards thread={thread} />)
    expect(document.activeElement).toBe(composer)
    composer.remove()
  })
})
