import { createSignal, Show, type JSX } from 'solid-js'
import { Icon } from '../Icon'

/** The thread header's title: click it, or focus it and press Enter, to rename the thread in place. */
export function ThreadTitle(props: { title: string | null; onRename: (title: string) => void }): JSX.Element {
  const [draft, setDraft] = createSignal<string | null>(null)
  let input: HTMLInputElement | undefined
  let button: HTMLButtonElement | undefined
  const start = () => {
    setDraft(props.title ?? '')
    queueMicrotask(() => {
      input?.focus()
      input?.select()
    })
  }
  // Runs once: Enter or Escape unmounts the input, and a blur that follows finds no draft.
  const finish = (save: boolean) => {
    const next = draft()?.trim()
    if (next === undefined) return
    setDraft(null)
    if (save && next && next !== (props.title ?? '').trim()) props.onRename(next)
  }
  const refocus = () => queueMicrotask(() => button?.focus())

  // The negative margin sits on the heading, not its children: on a child it would shrink the width the header lays out for the title.
  return <h1 class="-mx-1.5 min-w-0 max-w-[50%] shrink text-[15px] font-semibold max-md:max-w-none">
    <Show when={draft() !== null} fallback={
      <button
        ref={button}
        type="button"
        title="Rename thread"
        class={`${BOX} group/title flex max-w-full items-center gap-1.5 border-transparent pr-1.5 text-left hover:bg-surface`}
        onClick={start}
      >
        <span class="truncate">{props.title?.trim() || PLACEHOLDER}</span>
        <Icon name="pen" class="shrink-0 text-fg-muted opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100" />
      </button>
    }>
      {/* The hidden copy sizes the field to its text, so the title stays where it was and the header beside it does not jump. */}
      <span class="grid max-w-full">
        <span aria-hidden="true" class={`${BOX} ${FIELD_END} invisible col-start-1 row-start-1 overflow-hidden whitespace-pre border-transparent`}>{draft() || PLACEHOLDER}</span>
        <input
          ref={input}
          aria-label="Thread title"
          placeholder={PLACEHOLDER}
          size={1}
          class={`${BOX} ${FIELD_END} col-start-1 row-start-1 w-full min-w-0 border-field-border bg-field text-fg outline-none placeholder:text-fg-muted focus:border-fg-subtle`}
          value={draft() ?? ''}
          onInput={event => setDraft(event.currentTarget.value)}
          onBlur={() => finish(true)}
          onKeyDown={event => {
            event.stopPropagation()
            if (event.isComposing) return
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault()
              finish(event.key === 'Enter')
              refocus()
            }
          }}
        />
      </span>
    </Show>
  </h1>
}

/** The title's box at rest and while editing: identical, so starting an edit moves no text. */
const BOX = 'rounded-lg border py-0.5 pl-1.5'
/** Where the resting title shows its pen (gap-1.5, 16px icon, pr-1.5), the field keeps the same room for the caret. */
const FIELD_END = 'pr-[calc(--spacing(3)+16px)]'
/** Shown at rest and as the field's placeholder: a blank title leaves the thread untitled. */
const PLACEHOLDER = 'Untitled thread'
