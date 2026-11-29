import { Show, type JSX } from 'solid-js'
import { Icon } from '../Icon'
import type { Chip } from './chips'

export function ChipView(props: { chip: Chip; onRetry(): void; onRemove(): void }): JSX.Element {
  return <div class="flex max-w-56 items-center gap-2 rounded-md border border-border bg-surface-2 p-1 text-xs">
    <img class="h-8 w-8 rounded object-cover" src={props.chip.previewUrl} alt="" />
    <div class="min-w-0 flex-1">
      <div class="truncate">{props.chip.file.name}</div>
      <Show when={props.chip.error} fallback={<div class="text-fg-muted">{Math.ceil(props.chip.file.size / 1024)} KB · {props.chip.status}</div>}>
        <div class="truncate text-danger">{props.chip.error}</div>
      </Show>
    </div>
    <Show when={props.chip.status === 'failed'}><button type="button" class="text-fg-muted hover:text-fg" onClick={props.onRetry}>Retry</button></Show>
    <button type="button" class="text-fg-muted hover:text-fg" aria-label={`Remove ${props.chip.file.name}`} onClick={props.onRemove}><Icon name="x" /></button>
  </div>
}
