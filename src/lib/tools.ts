import type { ToolCall } from '../state/types'

export const OUTPUT_LINE_CAP = 400
export const ARGUMENT_CHARACTER_CAP = 10_000

function truncate(text: string): string {
  const line = text.split('\n', 1)[0] ?? ''
  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

export function toolTarget(tool: ToolCall): string {
  if (tool.context) return truncate(tool.context)
  const args = tool.args
  const target = args?.command ?? args?.path ?? args?.file_path ?? args?.url ?? args?.query
  if (typeof target === 'string') return truncate(target)
  return truncate(tool.argsText ?? '')
}

export function prettyArgs(tool: ToolCall): string {
  return tool.args ? JSON.stringify(tool.args, null, 2) : tool.argsText ?? ''
}

export function capLines(text: string, cap: number): { text: string; hidden: number } {
  const lines = text.split('\n')
  return lines.length <= cap ? { text, hidden: 0 } : { text: lines.slice(0, cap).join('\n'), hidden: lines.length - cap }
}

export function capCharacters(text: string, cap: number): { text: string; truncated: boolean } {
  return text.length <= cap ? { text, truncated: false } : { text: `${text.slice(0, cap)}…`, truncated: true }
}
