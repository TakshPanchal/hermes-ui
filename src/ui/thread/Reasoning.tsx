import { createSignal, type JSX } from 'solid-js'
import { Icon } from '../Icon'

export function Reasoning(props: { text: string; startedAt: number | null; endedAt: number | null; streaming: boolean }): JSX.Element {
  const [open, setOpen] = createSignal(false)
  return <details open={open()} onToggle={event => setOpen(event.currentTarget.open)} class="group/thought mb-3 text-[14px] text-fg-muted">
    <summary class="inline-flex cursor-pointer list-none items-center gap-1 select-none hover:text-fg [&::-webkit-details-marker]:hidden"><span>{props.streaming ? 'Thinking…' : props.startedAt === null ? 'Thought' : `Thought for ${Math.max(0, Math.round(((props.endedAt ?? Date.now()) - props.startedAt) / 1000))}s`}</span><Icon name="chevron" class="-rotate-90 transition-transform duration-150 group-open/thought:rotate-0" /></summary>
    <div class="mt-2 whitespace-pre-wrap border-l border-border pl-4 leading-relaxed">{props.text}</div>
  </details>
}
