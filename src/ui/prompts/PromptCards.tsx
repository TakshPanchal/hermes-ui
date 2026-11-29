import { For, type JSX } from 'solid-js'
import type { ThreadState } from '../../state/types'
import { ApprovalCard } from './ApprovalCard'
import { ClarifyCard } from './ClarifyCard'

export function PromptCards(props: { thread: ThreadState }): JSX.Element {
  const autoFocus = () => {
    const composer = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-composer-input]')
    const active = document.activeElement
    return (active === null || active === document.body || active === composer) && (composer === null || composer.value.trim() === '')
  }

  return <For each={props.thread.prompts}>{prompt => prompt.kind === 'approval'
    ? <ApprovalCard sessionId={props.thread.sessionId} prompt={prompt} autoFocus={autoFocus()} />
    : <ClarifyCard sessionId={props.thread.sessionId} prompt={prompt} autoFocus={autoFocus()} />
  }</For>
}
