import { createSignal, For, onMount, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { clarifyAnswer } from '../../lib/prompts'
import type { Prompt } from '../../state/types'
import { toasts } from '../toasts'

export function ClarifyCard(props: { sessionId: string; prompt: Extract<Prompt, { kind: 'clarify' }>; autoFocus: boolean }): JSX.Element {
  const app = useApp()
  const [selected, setSelected] = createSignal<string[]>([])
  const [text, setText] = createSignal('')
  const [submitting, setSubmitting] = createSignal(false)
  let card!: HTMLElement
  const questionId = `question-${props.prompt.promptId}`

  onMount(() => { if (props.autoFocus) card.focus() })

  const submit = (answer: string) => {
    if (submitting() || !answer) return
    setSubmitting(true)
    void app.threads.respondClarify(props.sessionId, props.prompt.promptId, answer)
      .catch((error: unknown) => {
        const active = document.activeElement
        if (active === document.body || card.contains(active)) card.focus()
        toasts.error(error instanceof Error ? error.message : 'Could not answer question')
      })
      .finally(() => setSubmitting(false))
  }

  const choose = (choice: string) => {
    if (submitting()) return
    if (!props.prompt.multiSelect) {
      submit(choice)
      return
    }
    setSelected(current => current.includes(choice) ? current.filter(item => item !== choice) : [...current, choice])
  }

  return <section
    ref={card}
    role="group"
    aria-labelledby={questionId}
    tabindex="-1"
    class="rounded-md border border-ink bg-surface p-3"
    onKeyDown={event => {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLTextAreaElement || !/^[1-9]$/.test(event.key)) return
      const choice = props.prompt.choices[Number(event.key) - 1]
      if (choice === undefined) return
      event.preventDefault()
      choose(choice)
    }}
  >
    <p id={questionId} class="font-medium">{props.prompt.question ?? 'Question from Hermes'}</p>
    <div class="mt-3 flex flex-wrap gap-2">
      <For each={props.prompt.choices}>{(choice, index) => <button
        type="button"
        class={`rounded-md border px-2 py-1 ${selected().includes(choice) ? 'border-ink' : 'border-border'}`}
        aria-pressed={props.prompt.multiSelect ? selected().includes(choice) : undefined}
        disabled={submitting()}
        onClick={() => choose(choice)}
      >{index() + 1}. {choice}</button>}</For>
    </div>
    <textarea
      class="mt-3 w-full rounded-md border border-border bg-bg p-2"
      rows="2"
      value={text()}
      aria-label="Your answer"
      disabled={submitting()}
      onInput={event => setText(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.isComposing || event.key !== 'Enter' || event.shiftKey) return
        event.preventDefault()
        submit(clarifyAnswer(selected(), text()))
      }}
    />
    {props.prompt.multiSelect && <button type="button" class="mt-2 rounded-md border border-border px-2 py-1" disabled={submitting()} onClick={() => submit(clarifyAnswer(selected(), text()))}>Submit</button>}
  </section>
}
