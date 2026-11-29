import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Markdown } from '../../../src/ui/thread/Markdown'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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
