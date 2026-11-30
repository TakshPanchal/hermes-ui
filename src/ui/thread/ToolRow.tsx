import { createMemo, createSignal, For, Show, type JSX } from 'solid-js'
import { Icon } from '../Icon'
import { formatDuration } from '../../lib/time'
import { ARGUMENT_CHARACTER_CAP, capCharacters, capLines, clarifyView, OUTPUT_LINE_CAP, prettyArgs, toolResultView, toolTarget, type ClarifyItem, type ClarifyStatus, type ClarifyView } from '../../lib/tools'
import type { ToolCall } from '../../state/types'
import { TerminalRow } from './TerminalRow'

const LABEL = 'mb-1 text-[13px] font-medium text-fg-subtle'
const STATUS_TEXT: Record<ClarifyStatus, string> = { answered: '', unknown: '', skipped: 'Skipped', unanswered: 'No answer', pending: 'Waiting for your answer' }
const OUTCOME_TEXT: Record<string, string> = { cancelled: 'Cancelled before every question was answered.', timed_out: 'Timed out before every question was answered.', undelivered: 'No client was connected to answer.' }

export function ToolRow(props: { tool: ToolCall }): JSX.Element {
  const command = createMemo(() => {
    if (props.tool.name !== 'terminal') return null
    const command = props.tool.args?.command
    return typeof command === 'string' ? command : null
  })
  return <Show when={command()} fallback={<GenericToolRow tool={props.tool} />}>
    {text => <TerminalRow tool={props.tool} command={text()} />}
  </Show>
}

function GenericToolRow(props: { tool: ToolCall }): JSX.Element {
  const [expanded, setExpanded] = createSignal(false)
  return <div data-testid="tool-row" class="text-[14px]">
    <button class="flex w-full items-center gap-2 rounded-lg py-1 text-left text-fg-muted transition-colors duration-150 hover:text-fg" aria-expanded={expanded()} onClick={() => setExpanded(!expanded())}>
      <span class="grid size-4 shrink-0 place-items-center" aria-hidden="true">
        {props.tool.status === 'running' ? <span class="size-1.5 rounded-full bg-current motion-safe:animate-pulse" /> : <Icon name="check" class="size-3.5" />}
      </span>
      <span class="shrink-0 font-medium text-fg">{props.tool.name}</span>
      <span class="min-w-0 flex-1 truncate font-mono text-[13px]" title={toolTarget(props.tool)}>{toolTarget(props.tool)}</span>
      <Show when={props.tool.durationS !== null}><span class="shrink-0 text-[13px] tabular-nums text-fg-subtle">{formatDuration(props.tool.durationS ?? 0)}</span></Show>
      <Icon name="chevron" class={`shrink-0 transition-transform duration-150 ${expanded() ? '' : '-rotate-90'}`} />
    </button>
    {/* Details mount only when opened, so a long transcript never decodes results nobody looks at. */}
    <Show when={expanded()}>
      <div class="mt-1 mb-2 rounded-xl border border-border bg-code px-3 py-3 text-[13px] leading-relaxed sm:ml-6 sm:px-4">
        <ToolDetails tool={props.tool} />
      </div>
    </Show>
  </div>
}

function ToolDetails(props: { tool: ToolCall }): JSX.Element {
  const clarify = createMemo(() => clarifyView(props.tool))
  return <Show when={clarify()} fallback={<RawDetails tool={props.tool} />}>{view => <ClarifyAnswers view={view()} />}</Show>
}

function RawDetails(props: { tool: ToolCall }): JSX.Element {
  const [showAll, setShowAll] = createSignal(false)
  const result = createMemo(() => toolResultView(props.tool.resultText ?? props.tool.summary ?? ''))
  const argumentsText = createMemo(() => prettyArgs(props.tool))
  const cappedOutput = () => capLines(result().text, OUTPUT_LINE_CAP)
  const cappedArguments = () => capLines(argumentsText(), OUTPUT_LINE_CAP)
  const displayedArguments = () => capCharacters(cappedArguments().text, ARGUMENT_CHARACTER_CAP)
  const hasResult = () => result().text !== '' || result().images.length > 0 || result().facts.length > 0
  return <>
    <Show when={argumentsText()}>
      <section aria-label="Arguments">
        <div class={LABEL}>Arguments</div>
        <pre class="overflow-x-auto whitespace-pre-wrap break-words font-mono">{showAll() ? argumentsText() : displayedArguments().text}</pre>
      </section>
    </Show>
    <Show when={hasResult()}>
      <section aria-label="Result" class={argumentsText() ? 'mt-3 border-t border-border pt-3' : ''}>
        <div class={`${LABEL} flex flex-wrap items-baseline gap-x-4`}>
          <span>Result</span>
          <Show when={result().facts.length > 0}>
            <dl class="flex flex-wrap gap-x-3 font-normal">
              <For each={result().facts}>{fact => <div class="flex gap-1.5"><dt>{fact.key}</dt><dd class="font-mono text-fg-muted">{fact.value}</dd></div>}</For>
            </dl>
          </Show>
        </div>
        <Show when={result().images.length > 0}>
          <div class="mb-2 flex flex-wrap gap-2">
            <For each={result().images}>{src => <img src={src} alt="Image returned by the tool" loading="lazy" decoding="async" class="max-h-64 max-w-full rounded-lg border border-border object-contain" />}</For>
          </div>
        </Show>
        <Show when={result().text}>
          <pre class="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md font-mono text-fg-muted">{showAll() ? result().text : cappedOutput().text}</pre>
        </Show>
      </section>
    </Show>
    <Show when={!showAll() && (cappedArguments().hidden > 0 || displayedArguments().truncated || cappedOutput().hidden > 0)}><button class="mt-2 rounded text-fg underline underline-offset-2" onClick={() => setShowAll(true)}>show all</button></Show>
  </>
}

function ClarifyAnswers(props: { view: ClarifyView }): JSX.Element {
  const footer = () => [props.view.outcome ? OUTCOME_TEXT[props.view.outcome] : undefined, props.view.notice].filter(Boolean).join(' ')
  return <div class="text-[14px]">
    <ol class="divide-y divide-border">
      <For each={props.view.items}>{item => <li class="py-3 first:pt-0 last:pb-0">
        <p class="text-fg">{item.question}</p>
        <ClarifyChoices item={item} />
        <Show when={STATUS_TEXT[item.status]}><p class="mt-1.5 text-[13px] text-fg-subtle">{STATUS_TEXT[item.status]}</p></Show>
      </li>}</For>
    </ol>
    <Show when={footer()}><p class="mt-3 border-t border-border pt-3 text-[13px] text-fg-subtle">{footer()}</p></Show>
  </div>
}

/** Offered choices with the picked ones checked, then any typed answer (an open question, or "Other") as a picked row. */
function ClarifyChoices(props: { item: ClarifyItem }): JSX.Element {
  const rows = () => [
    ...props.item.choices.map(text => ({ text, picked: props.item.answers.includes(text) })),
    ...props.item.answers.filter(answer => !props.item.choices.includes(answer)).map(text => ({ text, picked: true })),
  ]
  return <Show when={rows().length > 0}>
    <ul class="mt-1.5 space-y-0.5">
      <For each={rows()}>{row => <li class={`flex items-start gap-2 ${row.picked ? 'font-medium text-fg' : 'text-fg-muted'}`}>
        <span class="grid h-[1lh] w-4 shrink-0 place-items-center" aria-hidden="true">
          {row.picked ? <Icon name="check" class="size-3.5" /> : <span class="size-1 rounded-full bg-current opacity-60" />}
        </span>
        <span class="min-w-0 break-words">
          <Show when={row.picked}><span class="sr-only">Selected: </span></Show>
          {row.text}
        </span>
      </li>}</For>
    </ul>
  </Show>
}
