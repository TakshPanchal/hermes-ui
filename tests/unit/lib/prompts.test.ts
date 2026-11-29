import { describe, expect, it } from 'vitest'
import { approvalKeys, approvalLabel, clarifyAnswer } from '../../../src/lib/prompts'

describe('approval helpers', () => {
  it('maps only recognized choices to their card-local keys', () => {
    expect([...approvalKeys(['once', 'Session', 'skip', 'deny'])]).toEqual([['o', 'once'], ['s', 'Session'], ['d', 'deny']])
    expect(approvalLabel('always')).toBe('Always allow')
    expect(approvalLabel('custom')).toBe('custom')
  })
})

describe('clarifyAnswer', () => {
  it('prefers non-blank free text and otherwise joins selected choices', () => {
    expect(clarifyAnswer(['a', 'b'], '  explanation  ')).toBe('explanation')
    expect(clarifyAnswer(['a', 'b'], '   ')).toBe('a, b')
  })
})
