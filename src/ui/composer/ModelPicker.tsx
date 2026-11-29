import * as Combobox from '@kobalte/core/combobox'
import { Icon } from '../Icon'
import { Show, onCleanup, onMount, type JSX } from 'solid-js'
import type { ModelChoice } from '../../state/models'
import type { ModelSelection } from '../../state/types'

export function ModelPicker(props: { choices: ModelChoice[]; value: ModelSelection | null; onChange(selection: ModelSelection): void; confirmation: string | null; onConfirm(): void; onCancel(): void }): JSX.Element {
  let input: HTMLInputElement | undefined
  const focus = () => input?.focus()
  onMount(() => window.addEventListener('hermes-ui:focus-model', focus))
  onCleanup(() => window.removeEventListener('hermes-ui:focus-model', focus))
  const selected = () => props.choices.find(choice => choice.model === props.value?.model && choice.provider === props.value?.provider) ?? undefined

  return <div class="min-w-0">
    <Combobox.Root<ModelChoice> options={props.choices} value={selected()} optionValue={choice => `${choice.provider}:${choice.model}`} optionLabel={choice => choice.model} optionTextValue={choice => `${choice.providerName} ${choice.model}`} onChange={choice => choice && props.onChange({ model: choice.model, provider: choice.provider })} itemComponent={item => <Combobox.Item item={item.item} class="cursor-pointer rounded-lg px-3 py-1.5 ui-highlighted:bg-surface-2"><Combobox.ItemLabel><span class="text-fg-muted">{item.item.rawValue.providerName}</span> {item.item.rawValue.model}</Combobox.ItemLabel></Combobox.Item>}>
      <Combobox.Control class="flex items-center gap-1 rounded-full px-2.5 py-1.5 hover:bg-surface-2 focus-within:bg-surface-2">
        <Combobox.Input ref={input} class="w-auto min-w-16 max-w-56 bg-transparent text-fg outline-none [field-sizing:content] placeholder:text-fg-muted" aria-label="Model" placeholder="Model" />
        <Combobox.Trigger class="text-fg-muted hover:text-fg" aria-label={selected() ? `Model: ${selected()!.model}` : 'Model'}><Combobox.Icon><Icon name="chevron" class="h-3.5 w-3.5" /></Combobox.Icon></Combobox.Trigger>
      </Combobox.Control>
      <Combobox.Portal>
        <Combobox.Content class="z-30 mt-1 max-h-72 overflow-y-auto rounded-2xl border border-border bg-surface p-1.5 shadow-lg">
          <Combobox.Listbox />
        </Combobox.Content>
      </Combobox.Portal>
    </Combobox.Root>
    <Show when={props.confirmation}><div class="absolute inset-x-0 bottom-full mb-2 rounded-2xl border border-border bg-surface p-4 text-[14px] shadow-lg"><div>{props.confirmation}</div><div class="mt-3 flex gap-2"><button type="button" class="rounded-full bg-ink px-3.5 py-1.5 text-bg" onClick={props.onConfirm}>Switch anyway</button><button type="button" class="rounded-full px-3.5 py-1.5 hover:bg-surface-2" onClick={props.onCancel}>Keep current</button></div></div></Show>
  </div>
}
