import { describe, expect, it } from 'vitest'
import { capLines, prettyArgs, toolTarget } from '../../../src/lib/tools'

const tool = { id: 't', name: 'shell', context: null, args: { command: 'echo hello' }, argsText: null, status: 'done' as const, durationS: 1, summary: null, resultText: null, inlineDiff: null, progress: null }

describe('tool helpers', () => {
  it('chooses a useful target and pretty-prints object arguments', () => {
    expect(toolTarget(tool)).toBe('echo hello')
    expect(prettyArgs(tool)).toBe('{\n  "command": "echo hello"\n}')
  })

  it('caps output at complete lines', () => {
    expect(capLines('one\ntwo\nthree', 2)).toEqual({ text: 'one\ntwo', hidden: 1 })
  })
})
