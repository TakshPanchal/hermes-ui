import * as Select from '@kobalte/core/select'
import { Show, type JSX } from 'solid-js'
import { Icon } from '../Icon'

export function ReasoningPicker(props: { levels: readonly string[] | null; value: string | null; onChange(value: string | null): void }): JSX.Element {
  return <Show when={props.levels}>
    {levels => <Select.Root<string> options={[...levels()]} value={props.value ?? undefined} onChange={value => props.onChange(value ?? null)} placeholder="Default" itemComponent={item => <Select.Item item={item.item} class="cursor-pointer rounded-lg px-3 py-1.5 capitalize ui-highlighted:bg-surface-2"><Select.ItemLabel>{item.item.rawValue}</Select.ItemLabel></Select.Item>}>
      <Select.Trigger class="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-fg-muted capitalize hover:bg-surface-2 hover:text-fg" aria-label="Reasoning:"><Select.Value<string>>{state => state.selectedOption() ?? 'Default'}</Select.Value><Select.Icon><Icon name="chevron" class="h-3.5 w-3.5" /></Select.Icon></Select.Trigger>
      <Select.Portal><Select.Content class="z-30 mt-1 min-w-36 rounded-2xl border border-border bg-surface p-1.5 shadow-lg"><Select.Listbox /></Select.Content></Select.Portal>
    </Select.Root>}
  </Show>
}
