import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { highlightCodeBlocks } from '../../../src/lib/highlight'
import { Markdown } from '../../../src/ui/thread/Markdown'

vi.mock('../../../src/lib/highlight', () => ({ highlightCodeBlocks: vi.fn(async () => undefined) }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.mocked(highlightCodeBlocks).mockClear()
  document.documentElement.removeAttribute('data-theme')
})

describe('Markdown code blocks', () => {
  it('labels a fenced block with its language and copies its code', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const screen = render(() => <Markdown source={'```toml\n[mcp]\nurl = "x"\n```'} streaming />)

    expect(screen.getByText('toml')).toBeTruthy()
    await fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))

    expect(writeText).toHaveBeenCalledWith('[mcp]\nurl = "x"\n')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
  })

  it('labels a block without a language as text', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const screen = render(() => <Markdown source={'```\nplain\n```'} streaming />)

    expect(screen.getByText('text')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })
})

describe('Markdown code highlighting', () => {
  const source = '```ts\nconst a = 1\n```'
  const themes = () => vi.mocked(highlightCodeBlocks).mock.calls.map(call => call[1])
  // MutationObserver reports on a microtask.
  const settle = async () => {
    await Promise.resolve()
    await Promise.resolve()
  }

  it('highlights again in the new theme when the theme override changes', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    render(() => <Markdown source={source} streaming={false} />)
    expect(themes()).toEqual(['light'])

    document.documentElement.dataset.theme = 'dark'
    await settle()
    expect(themes()).toEqual(['light', 'dark'])
    // The pass for the previous theme is told it is stale; the current one is not.
    expect(vi.mocked(highlightCodeBlocks).mock.calls.map(call => call[2]?.())).toEqual([true, false])
  })

  it('follows the OS scheme while no override is set, and stops listening on unmount', async () => {
    const listeners = new Set<() => void>()
    const query = { matches: false, addEventListener: (_type: string, listener: () => void) => void listeners.add(listener), removeEventListener: (_type: string, listener: () => void) => void listeners.delete(listener) }
    vi.stubGlobal('matchMedia', () => query)
    const screen = render(() => <Markdown source={source} streaming={false} />)
    expect(themes()).toEqual(['light'])

    query.matches = true
    listeners.forEach(listener => listener())
    expect(themes()).toEqual(['light', 'dark'])

    screen.unmount()
    expect(listeners.size).toBe(0)
  })

  it('leaves a streaming message alone when the theme changes', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const screen = render(() => <Markdown source={source} streaming />)
    const pre = screen.container.querySelector('pre')

    document.documentElement.dataset.theme = 'dark'
    await settle()
    expect(highlightCodeBlocks).not.toHaveBeenCalled()
    expect(screen.container.querySelector('pre')).toBe(pre)
  })
})
