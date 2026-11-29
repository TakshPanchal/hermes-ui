import { createSignal, Show, type JSX } from 'solid-js'
import { Icon } from '../Icon'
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
  return <div data-testid="tool-row" class="text-[14px]">
    <button class="flex w-full items-center gap-2 rounded-lg py-1 text-left text-fg-muted hover:text-fg" aria-expanded={expanded()} onClick={() => setExpanded(!expanded())}>
      <span class={props.tool.status === 'running' ? 'motion-safe:animate-pulse' : ''}>{props.tool.status === 'running' ? '◌' : '✓'}</span>
      <span class="font-medium text-fg">{props.tool.name}</span>
      <span class="min-w-0 flex-1 truncate font-mono text-[13px]">{toolTarget(props.tool)}</span>
      <Show when={props.tool.durationS !== null}><span class="text-[13px] text-fg-subtle">{formatDuration(props.tool.durationS ?? 0)}</span></Show>
      <Icon name="chevron" class={`shrink-0 transition-transform duration-150 ${expanded() ? '' : '-rotate-90'}`} />
    </button>
    <Show when={expanded()}>
      <div class="mt-1 mb-2 rounded-2xl border border-border bg-code px-4 py-3 font-mono text-[13px] leading-relaxed">
        <Show when={argumentsText()}><pre class="overflow-x-auto whitespace-pre-wrap">{showAll() ? argumentsText() : displayedArguments().text}</pre></Show>
        <Show when={output()}><pre class="mt-2 max-h-80 overflow-auto whitespace-pre-wrap text-fg-muted">{showAll() ? output() : cappedOutput().text}</pre></Show>
        <Show when={!showAll() && (cappedArguments().hidden > 0 || displayedArguments().truncated || cappedOutput().hidden > 0)}><button class="mt-2 font-sans text-fg underline underline-offset-2" onClick={() => setShowAll(true)}>show all</button></Show>
      </div>
    </Show>
  </div>
}
