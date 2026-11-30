import type { ToolCall } from '../state/types'
import { isRecord } from './guards'

export const OUTPUT_LINE_CAP = 400
export const ARGUMENT_CHARACTER_CAP = 10_000

function truncate(text: string): string {
  const line = text.split('\n', 1)[0] ?? ''
  return line.length > 200 ? `${line.slice(0, 199)}…` : line
}

export function toolTarget(tool: ToolCall): string {
  if (tool.context) return truncate(tool.context)
  const args = tool.args
  const target = args?.command ?? args?.path ?? args?.file_path ?? args?.url ?? args?.query
  if (typeof target === 'string') return truncate(target)
  return truncate(tool.argsText ?? '')
}

export function prettyArgs(tool: ToolCall): string {
  return tool.args ? JSON.stringify(scrubDataUris(tool.args), null, 2) : tool.argsText ?? ''
}

/** A tool result as people read it: prose or JSON text, any inline images, and short scalar facts (`exit_code`). */
export interface ToolResultView {
  text: string
  images: string[]
  facts: { key: string; value: string }[]
}

/** Hermes nests results: a `_multimodal` envelope, `{output, exit_code, …}`, or either one JSON-encoded inside `output`
 *  (stored history). Only those envelopes are decoded; any other JSON is re-indented from its own text, so numbers keep
 *  their exact digits. Base64 payloads never reach the text. */
export function toolResultView(text: string): ToolResultView {
  const value = parseJson(text)
  if (value === text) return { text, images: [], facts: [] }
  if (isRecord(value) && value._multimodal === true && Array.isArray(value.content)) {
    const parts = value.content.filter(isRecord)
    const urls = parts.flatMap(part => part.type === 'image_url' && isRecord(part.image_url) && typeof part.image_url.url === 'string' ? [part.image_url.url] : [])
    const texts = parts.flatMap(part => part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])
    // Only data URIs render: the page's CSP blocks remote images, so a remote one stays readable as its address.
    const remote = urls.filter(url => !DATA_IMAGE.test(url)).map(url => `Image: ${url}`)
    return { text: [...texts, ...remote].join('\n\n'), images: urls.filter(url => DATA_IMAGE.test(url)), facts: [] }
  }
  // Facts are shown from parsed values, so only values that parse exactly qualify (no unsafe integers or floats).
  if (isRecord(value) && typeof value.output === 'string' && Object.values(value).every(item => item === null || typeof item === 'string' || typeof item === 'boolean' || Number.isSafeInteger(item))) {
    const inner = toolResultView(value.output)
    const facts = Object.entries(value).flatMap(([key, item]) => key === 'output' || item === null || item === '' ? [] : [{ key, value: String(item) }])
    return { ...inner, facts: [...facts, ...inner.facts] }
  }
  return { text: indentJson(text.trim()), images: [], facts: [] }
}

export type ClarifyStatus = 'answered' | 'skipped' | 'unanswered' | 'pending' | 'unknown'
export interface ClarifyItem { question: string; choices: string[]; answers: string[]; status: ClarifyStatus }
export interface ClarifyView { items: ClarifyItem[]; outcome: string | null; notice: string | null }

/** A `clarify` call as questions and answers: questions from the arguments, answers from the result
 *  (`{responses: [{question, choices_offered, status, user_response}], outcome, notice?}`). Null when the result is
 *  something else (a tool error), so the row falls back to the raw view. */
export function clarifyView(tool: ToolCall): ClarifyView | null {
  if (tool.name !== 'clarify') return null
  const questions = Array.isArray(tool.args?.questions) ? tool.args.questions.filter(isRecord) : []
  let result = tool.resultText ? parseJson(tool.resultText) : null
  if (isRecord(result) && typeof result.output === 'string' && !('responses' in result)) result = parseJson(result.output)
  if (result !== null && !(isRecord(result) && Array.isArray(result.responses))) return null
  const responses = isRecord(result) && Array.isArray(result.responses) ? result.responses.filter(isRecord) : []
  if (questions.length === 0 && responses.length === 0) return null
  // Without a result the answer is either still owed (running) or was not sent to this client (non-verbose session).
  const missing: ClarifyStatus = tool.status === 'running' ? 'pending' : result === null ? 'unknown' : 'unanswered'
  const items = Array.from({ length: Math.max(questions.length, responses.length) }, (_, index): ClarifyItem => {
    const asked = questions[index]
    const response = responses[index]
    const answers = strings(response?.user_response)
    const status: ClarifyStatus = response === undefined ? missing : answers.length > 0 ? 'answered' : response.status === 'skipped' ? 'skipped' : 'unanswered'
    const question = response?.question ?? asked?.question
    return { question: typeof question === 'string' ? question : '', choices: strings(response?.choices_offered ?? asked?.choices), answers, status }
  })
  const outcome = isRecord(result) && typeof result.outcome === 'string' ? result.outcome : null
  const notice = isRecord(result) && typeof result.notice === 'string' ? result.notice : result === null && tool.status === 'done' ? tool.summary : null
  return { items, outcome, notice }
}

const DATA_IMAGE = /^data:image\//
const DATA_URI = /^data:([\w.+-]+\/[\w.+-]+);base64,/

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text
  try {
    return JSON.parse(trimmed)
  } catch {
    return text
  }
}

/** Base64 payloads become a short `[image/jpeg, 182 KB]` label: as text they are only noise. */
function scrubDataUris(value: unknown): unknown {
  if (typeof value === 'string') return dataUriLabel(value) ?? value
  if (Array.isArray(value)) return value.map(scrubDataUris)
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrubDataUris(item)]))
  return value
}

function dataUriLabel(value: string): string | null {
  const match = DATA_URI.exec(value)
  return match ? `[${match[1]}, ${Math.max(1, Math.round((value.length - match[0].length) * 0.75 / 1024))} KB]` : null
}

/** Two-space indentation of valid JSON text, token by token: no parse and reserialize, so `9007199254740993` and
 *  `1e400` stay as written. String tokens pass through verbatim except base64 data URIs, which become a label. */
function indentJson(text: string): string {
  let out = ''
  let depth = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (char === '"') {
      let end = index + 1
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      const token = text.slice(index, end + 1)
      const label = dataUriLabel(token.slice(1, -1))
      out += label === null ? token : `"${label}"`
      index = end
    } else if (char === '{' || char === '[') {
      let next = index + 1
      while (/\s/.test(text[next] ?? '')) next++
      if (text[next] === (char === '{' ? '}' : ']')) {
        out += char + text[next]
        index = next
      } else {
        depth++
        out += `${char}\n${'  '.repeat(depth)}`
      }
    } else if (char === '}' || char === ']') {
      depth--
      out += `\n${'  '.repeat(depth)}${char}`
    } else if (char === ',') {
      out += `,\n${'  '.repeat(depth)}`
    } else if (char === ':') {
      out += ': '
    } else if (!/\s/.test(char)) {
      out += char
    }
  }
  return out
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return value === '' ? [] : [value]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : []
}

export function capLines(text: string, cap: number): { text: string; hidden: number } {
  const lines = text.split('\n')
  return lines.length <= cap ? { text, hidden: 0 } : { text: lines.slice(0, cap).join('\n'), hidden: lines.length - cap }
}

export function capCharacters(text: string, cap: number): { text: string; truncated: boolean } {
  return text.length <= cap ? { text, truncated: false } : { text: `${text.slice(0, cap)}…`, truncated: true }
}
