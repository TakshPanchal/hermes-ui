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
    class="rounded-2xl border border-ink/40 bg-surface p-4 text-[14px]"
    onKeyDown={event => {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLTextAreaElement || !/^[1-9]$/.test(event.key)) return
      const choice = props.prompt.choices[Number(event.key) - 1]
      if (choice === undefined) return
      event.preventDefault()
      choose(choice)
    }}
  >
    <p id={questionId} class="font-semibold">{props.prompt.question ?? 'Question from Hermes'}</p>
    <div class="mt-4 flex flex-wrap gap-2">
      <For each={props.prompt.choices}>{(choice, index) => <button
        type="button"
        class={`rounded-full px-3.5 py-1.5 disabled:opacity-50 ${selected().includes(choice) ? 'bg-ink text-bg' : 'bg-surface-2 hover:bg-border'}`}
        aria-pressed={props.prompt.multiSelect ? selected().includes(choice) : undefined}
        disabled={submitting()}
        onClick={() => choose(choice)}
      ><span class="opacity-60">{index() + 1}.</span> {choice}</button>}</For>
    </div>
    <textarea
      class="mt-3 w-full resize-none rounded-2xl border border-field-border bg-field px-4 py-2.5 outline-none focus:border-fg-subtle placeholder:text-fg-subtle"
      rows="2"
      value={text()}
      aria-label="Your answer"
      placeholder="Or type your answer"
      disabled={submitting()}
      onInput={event => setText(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.isComposing || event.key !== 'Enter' || event.shiftKey) return
        event.preventDefault()
        submit(clarifyAnswer(selected(), text()))
      }}
    />
    {props.prompt.multiSelect && <button type="button" class="mt-3 rounded-full bg-ink px-3.5 py-1.5 text-bg disabled:opacity-50" disabled={submitting()} onClick={() => submit(clarifyAnswer(selected(), text()))}>Submit</button>}
  </section>
}
