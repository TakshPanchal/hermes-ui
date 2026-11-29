import { createSignal, type JSX } from 'solid-js'

export function Reasoning(props: { text: string; startedAt: number | null; endedAt: number | null; streaming: boolean }): JSX.Element {
  const [open, setOpen] = createSignal(false)
  return <details open={open()} onToggle={event => setOpen(event.currentTarget.open)} class="text-sm text-fg-muted">
    <summary class="cursor-pointer select-none">{props.streaming ? 'Thinking…' : props.startedAt === null ? 'Thought' : `Thought for ${Math.max(0, Math.round(((props.endedAt ?? Date.now()) - props.startedAt) / 1000))}s`}</summary>
    <div class="mt-2 whitespace-pre-wrap">{props.text}</div>
  </details>
}
