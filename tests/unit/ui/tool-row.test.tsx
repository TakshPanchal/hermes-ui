import { fireEvent, render } from '@solidjs/testing-library'
import { describe, expect, it } from 'vitest'
import { ToolRow } from '../../../src/ui/thread/ToolRow'

const tool = { id: 't1', name: 'shell', context: null, args: { command: 'pwd' }, argsText: null, status: 'done' as const, durationS: 12, summary: 'done', resultText: 'one\ntwo', inlineDiff: null, progress: null }

describe('ToolRow', () => {
  it('reveals pretty arguments and result after a click', async () => {
    const screen = render(() => <ToolRow tool={tool} />)
    expect(screen.getByTestId('tool-row')).toBeTruthy()
    const button = screen.getByRole('button', { name: /shell.*pwd/i })
    await fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText((_content, element) => element?.textContent === '{\n  "command": "pwd"\n}')).toBeTruthy()
    expect(screen.getByText((_content, element) => element?.textContent === 'one\ntwo')).toBeTruthy()
  })

  it('caps large pretty-printed arguments until show all is selected', async () => {
    const args = Object.fromEntries(Array.from({ length: 402 }, (_, index) => [`line${index}`, index]))
    const screen = render(() => <ToolRow tool={{ ...tool, args }} />)
    await fireEvent.click(screen.getByRole('button', { name: /shell/i }))
    expect(screen.getByRole('button', { name: /show all/i })).toBeTruthy()
  })

  it('caps a huge single-line argument until show all is selected', async () => {
    const content = 'x'.repeat(40_000)
    const screen = render(() => <ToolRow tool={{ ...tool, args: { path: 'notes.txt', content } }} />)
    await fireEvent.click(screen.getByRole('button', { name: /shell/i }))

    expect(screen.container.textContent).not.toContain(content)
    await fireEvent.click(screen.getByRole('button', { name: /show all/i }))
    expect(screen.container.textContent).toContain(content)
  })
})
