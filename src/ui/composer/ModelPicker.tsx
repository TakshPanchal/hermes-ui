import * as Combobox from '@kobalte/core/combobox'
import { Show, onCleanup, onMount, type JSX } from 'solid-js'
import type { ModelChoice } from '../../state/models'
import type { ModelSelection } from '../../state/types'

export function ModelPicker(props: { choices: ModelChoice[]; value: ModelSelection | null; onChange(selection: ModelSelection): void; confirmation: string | null; onConfirm(): void; onCancel(): void }): JSX.Element {
  let input: HTMLInputElement | undefined
  const focus = () => input?.focus()
  onMount(() => window.addEventListener('hermes-ui:focus-model', focus))
  onCleanup(() => window.removeEventListener('hermes-ui:focus-model', focus))
  const selected = () => props.choices.find(choice => choice.model === props.value?.model && choice.provider === props.value?.provider) ?? undefined

  return <div class="min-w-40">
    <Combobox.Root<ModelChoice> options={props.choices} value={selected()} optionValue={choice => `${choice.provider}:${choice.model}`} optionLabel={choice => choice.model} optionTextValue={choice => `${choice.providerName} ${choice.model}`} onChange={choice => choice && props.onChange({ model: choice.model, provider: choice.provider })} itemComponent={item => <Combobox.Item item={item.item} class="cursor-pointer rounded px-2 py-1 ui-highlighted:bg-surface-2"><Combobox.ItemLabel>{item.item.rawValue.providerName} · {item.item.rawValue.model}</Combobox.ItemLabel></Combobox.Item>}>
      <Combobox.Control class="flex items-center rounded-md border border-border bg-surface px-2 py-1">
        <Combobox.Input ref={input} class="min-w-0 flex-1 bg-transparent outline-none" aria-label="Model" placeholder="Model" />
        <Combobox.Trigger class="text-fg-muted" aria-label={selected() ? `Model: ${selected()!.model}` : 'Model'}><Combobox.Icon>⌄</Combobox.Icon></Combobox.Trigger>
      </Combobox.Control>
      <Combobox.Portal>
        <Combobox.Content class="z-30 mt-1 max-h-64 overflow-y-auto rounded-md border border-border bg-surface p-1">
          <Combobox.Listbox />
        </Combobox.Content>
      </Combobox.Portal>
    </Combobox.Root>
    <Show when={props.confirmation}><div class="mt-2 border border-ink p-2 text-xs"><div>{props.confirmation}</div><div class="mt-2 flex gap-2"><button type="button" onClick={props.onConfirm}>Switch anyway</button><button type="button" onClick={props.onCancel}>Keep current</button></div></div></Show>
  </div>
}
