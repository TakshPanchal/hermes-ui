import { describe, expect, it } from 'vitest'
import { capLines, clarifyView, prettyArgs, toolResultView, toolTarget } from '../../../src/lib/tools'

const tool = { id: 't', name: 'shell', context: null, args: { command: 'echo hello' }, argsText: null, status: 'done' as const, durationS: 1, summary: null, resultText: null, inlineDiff: null, progress: null }
const image = `data:image/jpeg;base64,${'A'.repeat(4096)}`

describe('tool helpers', () => {
  it('chooses a useful target and pretty-prints object arguments', () => {
    expect(toolTarget(tool)).toBe('echo hello')
    expect(prettyArgs(tool)).toBe('{\n  "command": "echo hello"\n}')
  })

  it('caps output at complete lines', () => {
    expect(capLines('one\ntwo\nthree', 2)).toEqual({ text: 'one\ntwo', hidden: 1 })
  })

  it('shows a terminal result as its output with the exit code beside it', () => {
    expect(toolResultView(JSON.stringify({ output: 'one\ntwo', exit_code: 0, error: null }))).toEqual({ text: 'one\ntwo', images: [], facts: [{ key: 'exit_code', value: '0' }] })
  })

  it('unwraps a multimodal envelope stored as JSON inside output, rendering the image instead of its base64', () => {
    const envelope = { _multimodal: true, content: [{ type: 'text', text: 'Image loaded.\n\nQuestion: layout' }, { type: 'image_url', image_url: { url: image } }], text_summary: 'Image attached' }
    const view = toolResultView(JSON.stringify({ output: JSON.stringify(envelope) }))
    expect(view.text).toBe('Image loaded.\n\nQuestion: layout')
    expect(view.images).toEqual([image])
  })

  it('replaces base64 payloads in generic JSON with a size label and keeps other text as sent', () => {
    expect(toolResultView(JSON.stringify({ shot: image })).text).toBe('{\n  "shot": "[image/jpeg, 3 KB]"\n}')
    expect(toolResultView('{not json').text).toBe('{not json')
  })

  it('keeps numbers exactly as the tool wrote them', () => {
    expect(toolResultView('{"id":9007199254740993,"value":1e400,"list":[1.10,{}],"empty":[]}').text)
      .toBe('{\n  "id": 9007199254740993,\n  "value": 1e400,\n  "list": [\n    1.10,\n    {}\n  ],\n  "empty": []\n}')
    expect(toolResultView('{"output":"done","id":9007199254740993}')).toEqual({ text: '{\n  "output": "done",\n  "id": 9007199254740993\n}', images: [], facts: [] })
  })

  it('formats strings containing JSON punctuation and escapes verbatim', () => {
    const text = '{"note":"a, b: {c} [d] \\"e\\""}'
    expect(toolResultView(text).text).toBe('{\n  "note": "a, b: {c} [d] \\"e\\""\n}')
  })
})

describe('clarifyView', () => {
  const questions = [
    { question: 'What should the review cover?', choices: ['Whole client', 'Only uncommitted'] },
    { question: 'Which angles matter?', choices: ['Bugs', 'Architecture', 'Visual'], multi_select: true },
    { question: 'Anything else?' },
  ]
  const clarify = { ...tool, name: 'clarify', args: { questions } }

  it('pairs each question with its answer, including multi-select and typed answers', () => {
    const resultText = JSON.stringify({ outcome: 'submitted', responses: [
      { question: 'What should the review cover?', choices_offered: ['Whole client', 'Only uncommitted'], status: 'answered', user_response: 'Whole client' },
      { question: 'Which angles matter?', choices_offered: ['Bugs', 'Architecture', 'Visual'], status: 'answered', user_response: ['Bugs', 'Visual'] },
      { question: 'Anything else?', choices_offered: null, status: 'skipped', user_response: null },
    ] })
    expect(clarifyView({ ...clarify, resultText })).toEqual({ outcome: 'submitted', notice: null, items: [
      { question: 'What should the review cover?', choices: ['Whole client', 'Only uncommitted'], answers: ['Whole client'], status: 'answered' },
      { question: 'Which angles matter?', choices: ['Bugs', 'Architecture', 'Visual'], answers: ['Bugs', 'Visual'], status: 'answered' },
      { question: 'Anything else?', choices: [], answers: [], status: 'skipped' },
    ] })
  })

  it('marks questions as waiting while the call runs and falls back to the raw view for a tool error', () => {
    expect(clarifyView({ ...clarify, status: 'running' })?.items.map(item => item.status)).toEqual(['pending', 'pending', 'pending'])
    expect(clarifyView({ ...clarify, resultText: JSON.stringify({ error: 'questions must be a non-empty array.' }) })).toBeNull()
  })
})
