import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { respondApproval, toastError } = vi.hoisted(() => ({
  respondApproval: vi.fn(() => Promise.resolve()),
  toastError: vi.fn(),
}))
vi.mock('../../../src/app-context', () => ({ useApp: () => ({ threads: { respondApproval } }) }))
vi.mock('../../../src/ui/toasts', () => ({ toasts: { error: toastError } }))
import { ApprovalCard } from '../../../src/ui/prompts/ApprovalCard'

function card() {
  return <ApprovalCard sessionId="s1" autoFocus={false} prompt={{ kind: 'approval', promptId: 'p1', executionGeneration: 2, choices: ['once', 'always'], command: 'rm -rf dist', description: 'Remove build output' }} />
}

afterEach(() => {
  cleanup()
  respondApproval.mockReset()
  respondApproval.mockResolvedValue(undefined)
  toastError.mockReset()
})

describe('ApprovalCard', () => {
  it('answers with a recognized key from inside its container', async () => {
    const screen = render(card)
    const group = screen.getByRole('group', { name: 'Approval required' })
    await fireEvent.keyDown(group, { key: 'o' })
    expect(respondApproval).toHaveBeenCalledWith('s1', 'p1', 'once')
    expect(screen.getByText('rm -rf dist')).toBeTruthy()
  })

  it('does not answer keys fired outside the card', async () => {
    render(card)
    const outside = document.body.appendChild(document.createElement('input'))
    outside.focus()
    await fireEvent.keyDown(outside, { key: 'o' })
    expect(respondApproval).not.toHaveBeenCalled()
  })

  it('does not answer modified shortcuts', () => {
    const screen = render(card)
    const group = screen.getByRole('group', { name: 'Approval required' })
    const event = new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true, cancelable: true })
    group.dispatchEvent(event)
    expect(respondApproval).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('disables choices while responding and avoids a double submit', async () => {
    let resolve!: () => void
    const promise = new Promise<void>(onResolve => { resolve = onResolve })
    respondApproval.mockReturnValueOnce(promise)
    const screen = render(card)
    const group = screen.getByRole('group', { name: 'Approval required' })
    const button = screen.getByRole('button', { name: /allow once/i }) as HTMLButtonElement
    await fireEvent.click(button)
    expect(button.disabled).toBe(true)
    await fireEvent.keyDown(group, { key: 'o' })
    expect(respondApproval).toHaveBeenCalledTimes(1)
    resolve()
    await Promise.resolve()
    await Promise.resolve()
    expect(button.disabled).toBe(false)
  })

  it('reports failed responses, re-enables choices, and restores card focus', async () => {
    respondApproval.mockRejectedValueOnce(new Error('Denied'))
    const screen = render(card)
    const group = screen.getByRole('group', { name: 'Approval required' })
    const button = screen.getByRole('button', { name: /allow once/i }) as HTMLButtonElement
    button.focus()
    await fireEvent.click(button)
    await Promise.resolve()
    await Promise.resolve()
    expect(toastError).toHaveBeenCalledWith('Denied')
    expect(button.disabled).toBe(false)
    expect(document.activeElement).toBe(group)
  })

  it('keeps composer focus after a failed response', async () => {
    let reject!: (error: Error) => void
    const response = new Promise<void>((_resolve, rejectPromise) => { reject = rejectPromise })
    respondApproval.mockReturnValueOnce(response)
    const screen = render(card)
    const button = screen.getByRole('button', { name: /allow once/i })
    const composer = document.body.appendChild(document.createElement('textarea'))
    composer.dataset.composerInput = ''
    try {
      await fireEvent.click(button)
      composer.focus()
      reject(new Error('Denied'))
      await Promise.resolve()
      await Promise.resolve()

      expect(document.activeElement).toBe(composer)
    } finally {
      composer.remove()
    }
  })
})
