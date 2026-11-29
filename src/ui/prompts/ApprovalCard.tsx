import { createSignal, onMount, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { approvalKeys, approvalLabel } from '../../lib/prompts'
import type { Prompt } from '../../state/types'
import { toasts } from '../toasts'

export function ApprovalCard(props: { sessionId: string; prompt: Extract<Prompt, { kind: 'approval' }>; autoFocus: boolean }): JSX.Element {
  const app = useApp()
  const [submitting, setSubmitting] = createSignal(false)
  const keys = approvalKeys(props.prompt.choices)
  const choiceKeys = new Map([...keys].map(([key, choice]) => [choice, key]))
  let card!: HTMLElement

  onMount(() => { if (props.autoFocus) card.focus() })

  const answer = (choice: string) => {
    if (submitting()) return
    setSubmitting(true)
    void app.threads.respondApproval(props.sessionId, props.prompt.promptId, choice)
      .catch((error: unknown) => {
        const active = document.activeElement
        if (active === document.body || card.contains(active)) card.focus()
        toasts.error(error instanceof Error ? error.message : 'Could not answer approval')
      })
      .finally(() => setSubmitting(false))
  }

  return <section
    ref={card}
    role="group"
    aria-label="Approval required"
    tabindex="-1"
    class="rounded-2xl border border-ink/40 bg-surface p-4 text-[14px]"
    onKeyDown={event => {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
      const choice = keys.get(event.key.toLowerCase())
      if (choice === undefined) return
      event.preventDefault()
      answer(choice)
    }}
  >
    <p class="font-semibold">Approval required</p>
    <Show when={props.prompt.command}>{command => <pre tabindex="0" class="mt-3 overflow-x-auto rounded-xl bg-code px-3 py-2 font-mono text-[13px]">{command()}</pre>}</Show>
    <Show when={props.prompt.description}>{description => <p class="mt-2 text-fg-muted">{description()}</p>}</Show>
    <div class="mt-4 flex flex-wrap gap-2">
      {props.prompt.choices.map((choice, index) => {
        const key = choiceKeys.get(choice)
        return <button type="button" class={`rounded-full px-3.5 py-1.5 disabled:opacity-50 ${index === 0 ? 'bg-ink text-bg' : 'bg-surface-2 hover:bg-border'}`} disabled={submitting()} onClick={() => answer(choice)}>
          {approvalLabel(choice)}{key === undefined ? '' : <span class="ml-1.5 opacity-60">{key.toUpperCase()}</span>}
        </button>
      })}
    </div>
  </section>
}
