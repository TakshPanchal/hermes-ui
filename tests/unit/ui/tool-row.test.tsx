import { fireEvent, render } from '@solidjs/testing-library'
import { describe, expect, it } from 'vitest'
import { ToolRow } from '../../../src/ui/thread/ToolRow'

const tool = { id: 't1', name: 'shell', context: null, args: { command: 'pwd' }, argsText: null, status: 'done' as const, durationS: 12, summary: 'done', resultText: 'one\ntwo', inlineDiff: null, progress: null }

describe('ToolRow', () => {
  it('keeps the exact terminal command visible when toggling successful output', async () => {
    const command = 'printf "%s\\n" "$HOME" && pwd'
    const screen = render(() => <ToolRow tool={{ ...tool, name: 'terminal', context: 'printf + 1 command', args: { command }, resultText: '{"output":"worktree","exit_code":0}' }} />)
    expect(screen.getByText(command)).toBeTruthy()
    const output = screen.getByRole('button', { name: 'Output' })
    expect(screen.queryByText('worktree')).toBeNull()
    await fireEvent.click(output)
    expect(screen.getByText('worktree')).toBeTruthy()
    expect(screen.getByText(command)).toBeTruthy()
    expect(screen.queryByLabelText('Arguments')).toBeNull()
  })

  it('opens failed terminal output even when the diagnostic is outside stdout', async () => {
    const screen = render(() => <ToolRow tool={{ ...tool, name: 'terminal', resultText: '{"output":"","exit_code":-1,"error":"Command denied"}' }} />)
    expect(screen.getByText('Command denied')).toBeTruthy()
    await fireEvent.click(screen.getByRole('button', { name: 'Output' }))
    expect(screen.queryByText('Command denied')).toBeNull()
    expect(screen.getByText(/^exit -1\b/)).toBeTruthy()
  })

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

  it('renders a clarify call as questions with the chosen answers marked selected', async () => {
    const clarify = { ...tool, name: 'clarify', args: { questions: [{ question: 'Which angles matter?', choices: ['Bugs', 'Architecture'], multi_select: true }] }, resultText: JSON.stringify({ outcome: 'submitted', responses: [{ question: 'Which angles matter?', choices_offered: ['Bugs', 'Architecture'], status: 'answered', user_response: ['Bugs'] }] }) }
    const screen = render(() => <ToolRow tool={clarify} />)
    await fireEvent.click(screen.getByRole('button', { name: /clarify/i }))

    expect(screen.getByText('Which angles matter?')).toBeTruthy()
    expect(screen.getByText('Bugs').closest('li')?.textContent).toBe('Selected: Bugs')
    expect(screen.getByText('Architecture').closest('li')?.textContent).toBe('Architecture')
    expect(screen.container.textContent).not.toContain('"responses"')
  })
})
