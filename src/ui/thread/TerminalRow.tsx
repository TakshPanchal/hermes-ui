import { createMemo, createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { formatDuration } from '../../lib/time'
import { toolResultView } from '../../lib/tools'
import type { ToolCall } from '../../state/types'
import { Icon } from '../Icon'
import { toasts } from '../toasts'

export function TerminalRow(props: { tool: ToolCall; command: string }): JSX.Element {
  const [fullCommand, setFullCommand] = createSignal(false)
  const [overflows, setOverflows] = createSignal(false)
  const [outputChoice, setOutputChoice] = createSignal<boolean>()
  const result = createMemo(() => toolResultView(props.tool.resultText ?? (props.tool.status === 'done' ? props.tool.summary : '') ?? ''))
  const exit = createMemo(() => result().facts.find(fact => fact.key === 'exit_code')?.value)
  const details = createMemo(() => result().facts.filter(fact => fact.key !== 'exit_code'))
  const failed = () => props.tool.isError || (exit() !== undefined && Number(exit()) !== 0) || details().some(fact => fact.key === 'error' && fact.value !== 'false')
  const open = () => outputChoice() ?? failed()
  const hasOutput = () => result().text !== '' || result().images.length > 0 || details().length > 0
  let commandText!: HTMLPreElement
  onMount(() => {
    // Observe the unclipped text so wrapping, font changes and resizes update the disclosure in either state.
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setOverflows(commandText.offsetHeight > 2 * parseFloat(getComputedStyle(commandText).lineHeight) + 1))
    observer.observe(commandText)
    onCleanup(() => observer.disconnect())
  })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.command)
      toasts.info('Command copied')
    } catch {
      toasts.error('Could not copy to the clipboard')
    }
  }
  return <section data-testid="tool-row" aria-label="Terminal" class="min-w-0 rounded-xl border border-border bg-code px-3 py-2 text-[13px] leading-5">
    <div class="flex items-start gap-2">
      <span aria-hidden="true" class="select-none font-mono text-fg-muted">$</span>
      <div class="min-w-0 flex-1">
        <div class={fullCommand() ? '' : 'max-h-[2lh] overflow-hidden'}>
          <pre ref={commandText} class="whitespace-pre-wrap font-mono text-fg [overflow-wrap:anywhere]">{props.command}</pre>
        </div>
        <Show when={overflows()}><button type="button" class="min-h-6 text-fg-muted hover:text-fg hover:underline" aria-expanded={fullCommand()} onClick={() => setFullCommand(!fullCommand())}>{fullCommand() ? 'Show less' : 'Show full command'}</button></Show>
      </div>
      <span class={`shrink-0 text-xs leading-5 tabular-nums ${failed() ? 'text-danger' : 'text-fg-muted'}`}>
        {props.tool.status === 'running' ? 'Running' : exit() !== undefined ? `exit ${exit()}` : failed() ? 'Failed' : 'Done'}
        <Show when={props.tool.durationS !== null}> · {formatDuration(props.tool.durationS ?? 0)}</Show>
      </span>
      <button type="button" aria-label="Copy command" title="Copy command" class="grid size-7 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-surface hover:text-fg" onClick={copy}><Icon name="copy" class="size-3.5" /></button>
    </div>
    <Show when={hasOutput() || failed()}>
      <button type="button" class="flex min-h-7 items-center gap-1 rounded text-fg-muted hover:text-fg" aria-expanded={open()} onClick={() => setOutputChoice(!open())}>
        <Icon name="chevron" class={`size-3.5 ${open() ? '' : '-rotate-90'}`} /> Output
      </button>
      <Show when={open()}>
        <div class="mt-1 max-h-80 overflow-auto border-t border-border pt-2">
          <For each={details()}>{fact => <div class="flex gap-2 [overflow-wrap:anywhere]"><span class="text-fg-muted">{fact.key}</span><span>{fact.value}</span></div>}</For>
          <Show when={result().text}><pre class="whitespace-pre-wrap font-mono [overflow-wrap:anywhere]">{result().text}</pre></Show>
          <For each={result().images}>{src => <img src={src} alt="Terminal output" loading="lazy" class="max-h-64 max-w-full object-contain" />}</For>
          <Show when={!hasOutput()}><span class="text-fg-muted">No output</span></Show>
        </div>
      </Show>
    </Show>
  </section>
}
