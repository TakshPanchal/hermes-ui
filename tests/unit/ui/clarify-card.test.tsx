import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { respondClarify, toastError } = vi.hoisted(() => ({
  respondClarify: vi.fn(() => Promise.resolve()),
  toastError: vi.fn(),
}))
vi.mock('../../../src/app-context', () => ({ useApp: () => ({ threads: { respondClarify } }) }))
vi.mock('../../../src/ui/toasts', () => ({ toasts: { error: toastError } }))
import { ClarifyCard } from '../../../src/ui/prompts/ClarifyCard'

function card(multiSelect = false) {
  return <ClarifyCard sessionId="s1" autoFocus={false} prompt={{ kind: 'clarify', promptId: 'p1', executionGeneration: 2, choices: ['red', 'blue'], question: 'Choose colors', multiSelect }} />
}

afterEach(() => {
  cleanup()
  respondClarify.mockReset()
  respondClarify.mockResolvedValue(undefined)
  toastError.mockReset()
})

describe('ClarifyCard', () => {
  it('toggles multi-select choices and submits their comma-separated answer', async () => {
    const screen = render(() => card(true))
    await fireEvent.click(screen.getByRole('button', { name: '1. red' }))
    await fireEvent.click(screen.getByRole('button', { name: '2. blue' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(respondClarify).toHaveBeenCalledWith('s1', 'p1', 'red, blue')
  })

  it('submits free text with Enter but leaves Shift+Enter alone', async () => {
    const screen = render(() => card())
    const input = screen.getByRole('textbox', { name: 'Your answer' }) as HTMLTextAreaElement
    input.value = 'because'
    await fireEvent.input(input)
    const shiftEnter = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })
    input.dispatchEvent(shiftEnter)
    expect(shiftEnter.defaultPrevented).toBe(false)
    expect(respondClarify).not.toHaveBeenCalled()
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(respondClarify).toHaveBeenCalledWith('s1', 'p1', 'because')
  })

  it('does not turn numeric text into a choice selection', async () => {
    const screen = render(() => card())
    const input = screen.getByRole('textbox', { name: 'Your answer' })
    await fireEvent.keyDown(input, { key: '1' })
    expect(respondClarify).not.toHaveBeenCalled()
  })

  it('does not submit text while composing or an empty answer', async () => {
    const screen = render(() => card())
    const input = screen.getByRole('textbox', { name: 'Your answer' }) as HTMLTextAreaElement
    input.value = 'because'
    await fireEvent.input(input)
    await fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    input.value = ''
    await fireEvent.input(input)
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(respondClarify).not.toHaveBeenCalled()
  })

  it('does not consume Ctrl+number shortcuts', () => {
    const screen = render(() => card())
    const group = screen.getByRole('group', { name: 'Choose colors' })
    const event = new KeyboardEvent('keydown', { key: '1', ctrlKey: true, bubbles: true, cancelable: true })
    group.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(respondClarify).not.toHaveBeenCalled()
  })

  it('reports failed responses and restores card focus', async () => {
    respondClarify.mockRejectedValueOnce(new Error('Unavailable'))
    const screen = render(() => card())
    const group = screen.getByRole('group', { name: 'Choose colors' })
    const button = screen.getByRole('button', { name: '1. red' }) as HTMLButtonElement
    button.focus()
    await fireEvent.click(button)
    await Promise.resolve()
    await Promise.resolve()
    expect(toastError).toHaveBeenCalledWith('Unavailable')
    expect(button.disabled).toBe(false)
    expect(document.activeElement).toBe(group)
  })

  it('keeps composer focus after a failed response', async () => {
    let reject!: (error: Error) => void
    const response = new Promise<void>((_resolve, rejectPromise) => { reject = rejectPromise })
    respondClarify.mockReturnValueOnce(response)
    const screen = render(() => card())
    const button = screen.getByRole('button', { name: '1. red' })
    const composer = document.body.appendChild(document.createElement('textarea'))
    composer.dataset.composerInput = ''
    try {
      await fireEvent.click(button)
      composer.focus()
      reject(new Error('Unavailable'))
      await Promise.resolve()
      await Promise.resolve()

      expect(document.activeElement).toBe(composer)
    } finally {
      composer.remove()
    }
  })
})
