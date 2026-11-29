import { fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppContext, type App } from '../../../src/app-context'
import { toasts } from '../../../src/ui/toasts'
import { TurnView } from '../../../src/ui/thread/TurnView'

const app = {} as App

const userTurn = {
  kind: 'user' as const,
  id: 'u1',
  text: 'Attached images',
  submissionId: null,
  images: [
    { path: '/private/preview.png', mime: 'image/png', name: 'preview.png', previewUrl: 'data:image/png;base64,AA==' },
    { path: '/private/no-preview.png', mime: 'image/png', name: 'no-preview.png' },
  ],
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('TurnView images', () => {
  it('uses the browser preview when one is available and a filename chip otherwise', () => {
    const screen = render(() => <AppContext.Provider value={app}><TurnView sessionId="s1" turn={userTurn} previous={undefined} /></AppContext.Provider>)
    const preview = screen.getByAltText('preview.png') as HTMLImageElement
    expect(preview.src).toBe('data:image/png;base64,AA==')
    expect(screen.queryByAltText('no-preview.png')).toBeNull()
    expect(screen.getByText('no-preview.png')).toBeTruthy()
  })

  it('reports a retry failure instead of leaving it unhandled', async () => {
    const retry = vi.fn(() => Promise.reject(new Error('retry failed')))
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const assistant = {
      kind: 'assistant' as const,
      id: 'a1',
      turnId: null,
      parts: [],
      reasoning: '',
      reasoningStartedAt: null,
      reasoningEndedAt: null,
      generatingTool: null,
      status: 'error' as const,
      error: { message: 'retryable', recoverable: true },
      applied: {},
    }
    const screen = render(() => <AppContext.Provider value={{ threads: { retry } } as unknown as App}><TurnView sessionId="s1" turn={assistant} previous={userTurn} /></AppContext.Provider>)
    expect(screen.getByTestId('assistant-message')).toBeTruthy()
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await Promise.resolve()
    expect(retry).toHaveBeenCalledWith('s1', 'u1')
    expect(error).toHaveBeenCalledWith('retry failed')
  })

describe('TurnView assistant text', () => {
  it('marks answer markdown separately from reasoning', () => {
    const assistant = {
      kind: 'assistant' as const,
      id: 'a1',
      turnId: null,
      parts: [{ kind: 'text' as const, text: 'answer text' }],
      reasoning: 'private reasoning',
      reasoningStartedAt: 1,
      reasoningEndedAt: 2,
      generatingTool: null,
      status: 'complete' as const,
      error: null,
      applied: {},
    }
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const screen = render(() => <AppContext.Provider value={app}><TurnView sessionId="s1" turn={assistant} previous={undefined} /></AppContext.Provider>)

    expect(screen.getByTestId('assistant-text').textContent).toContain('answer text')
    expect(screen.getByTestId('assistant-text').textContent).not.toContain('private reasoning')
  })
})
})
