import { render } from '@solidjs/testing-library'
import { describe, expect, it } from 'vitest'
import { Reasoning } from '../../../src/ui/thread/Reasoning'

describe('Reasoning', () => {
  it('omits a duration when historical reasoning has no start time', () => {
    const screen = render(() => <Reasoning text="Historical reasoning" startedAt={null} endedAt={null} streaming={false} />)
    expect(screen.getByText('Thought')).toBeTruthy()
    expect(screen.queryByText(/Thought for/)).toBeNull()
  })

  it('clears the streaming label after a completed turn', () => {
    const screen = render(() => <Reasoning text="Completed reasoning" startedAt={1_000} endedAt={2_000} streaming={false} />)

    expect(screen.queryByText('Thinking…')).toBeNull()
    expect(screen.getByText('Thought for 1s')).toBeTruthy()
  })
})
