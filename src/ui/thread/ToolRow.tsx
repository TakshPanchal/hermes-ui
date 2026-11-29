import { createSignal, Show, type JSX } from 'solid-js'
import { formatDuration } from '../../lib/time'
import { ARGUMENT_CHARACTER_CAP, capCharacters, capLines, OUTPUT_LINE_CAP, prettyArgs, toolTarget } from '../../lib/tools'
import type { ToolCall } from '../../state/types'

export function ToolRow(props: { tool: ToolCall }): JSX.Element {
  const [expanded, setExpanded] = createSignal(false)
  const [showAll, setShowAll] = createSignal(false)
  const output = () => props.tool.resultText ?? props.tool.summary ?? ''
  const argumentsText = () => prettyArgs(props.tool)
  const cappedOutput = () => capLines(output(), OUTPUT_LINE_CAP)
  const cappedArguments = () => capLines(argumentsText(), OUTPUT_LINE_CAP)
  const displayedArguments = () => capCharacters(cappedArguments().text, ARGUMENT_CHARACTER_CAP)
  return <div data-testid="tool-row" class="font-mono text-[12.5px]">
    <button class="flex w-full gap-2 py-0.5 text-left text-fg-muted hover:text-fg" aria-expanded={expanded()} onClick={() => setExpanded(!expanded())}>
      <span>{props.tool.status === 'running' ? '◌' : '✓'}</span>
      <span>{props.tool.name}</span>
      <span class="min-w-0 flex-1 truncate">{toolTarget(props.tool)}</span>
      <Show when={props.tool.durationS !== null}><span>{formatDuration(props.tool.durationS ?? 0)}</span></Show>
    </button>
    <Show when={expanded()}>
      <div class="mb-2 rounded-md border border-border bg-surface-2 p-2">
        <Show when={argumentsText()}><pre class="overflow-x-auto whitespace-pre-wrap">{showAll() ? argumentsText() : displayedArguments().text}</pre></Show>
        <Show when={output()}><pre class="mt-2 max-h-80 overflow-auto whitespace-pre-wrap">{showAll() ? output() : cappedOutput().text}</pre></Show>
        <Show when={!showAll() && (cappedArguments().hidden > 0 || displayedArguments().truncated || cappedOutput().hidden > 0)}><button class="mt-1 text-fg underline" onClick={() => setShowAll(true)}>show all</button></Show>
      </div>
    </Show>
  </div>
}
