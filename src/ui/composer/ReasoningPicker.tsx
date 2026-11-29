import * as Select from '@kobalte/core/select'
import { Show, type JSX } from 'solid-js'

export function ReasoningPicker(props: { levels: readonly string[] | null; value: string | null; onChange(value: string | null): void }): JSX.Element {
  return <Show when={props.levels}>
    {levels => <Select.Root<string> options={[...levels()]} value={props.value ?? undefined} onChange={value => props.onChange(value ?? null)} placeholder="Default" itemComponent={item => <Select.Item item={item.item} class="cursor-pointer rounded px-2 py-1 ui-highlighted:bg-surface-2"><Select.ItemLabel>{item.item.rawValue}</Select.ItemLabel></Select.Item>}>
      <Select.Trigger class="rounded-md border border-border bg-surface px-2 py-1 text-left" aria-label="Reasoning:"><Select.Value<string>>{state => state.selectedOption() ?? 'Default'}</Select.Value><Select.Icon>⌄</Select.Icon></Select.Trigger>
      <Select.Portal><Select.Content class="z-30 mt-1 rounded-md border border-border bg-surface p-1"><Select.Listbox /></Select.Content></Select.Portal>
    </Select.Root>}
  </Show>
}
