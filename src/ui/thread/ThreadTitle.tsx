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
  return <h1 class={`-mx-1.5 min-w-0 max-w-[50%] text-[15px] font-semibold max-md:max-w-none ${draft() === null ? 'shrink' : 'flex-1'}`}>
    <Show when={draft() !== null} fallback={
      <button
        ref={button}
        type="button"
        title="Rename thread"
        class="group/title flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left hover:bg-surface"
        onClick={start}
      >
        <span class="truncate">{props.title?.trim() || 'Untitled thread'}</span>
        <Icon name="pen" class="shrink-0 text-fg-muted opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100" />
      </button>
    }>
      <input
        ref={input}
        aria-label="Thread title"
        class="w-full rounded-md border border-border bg-bg px-1.5 py-0.5 font-semibold outline-none"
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
    </Show>
  </h1>
}
