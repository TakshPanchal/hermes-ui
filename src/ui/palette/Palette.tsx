import * as Dialog from '@kobalte/core/dialog'
import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { rankLocal } from '../../state/sessions'
import type { SessionRow } from '../../state/types'
import { buildCommands, filterCommands, type PaletteCommand } from './commands'

type Result = { kind: 'command'; command: PaletteCommand } | { kind: 'thread'; row: SessionRow }

export function Palette(): JSX.Element {
  const app = useApp()
  const [query, setQuery] = createSignal('')
  const [serverRows, setServerRows] = createSignal<SessionRow[] | null>(null)
  const [selected, setSelected] = createSignal(0)
  const [searchSettled, setSearchSettled] = createSignal(true)
  let input: HTMLInputElement | undefined
  const optionRefs: HTMLElement[] = []
  let focusBeforeOpen: HTMLElement | null = null
  let skipFocusRestore = false
  let sequence = 0
  const commands = createMemo(() => filterCommands(buildCommands(app), query()))
  const localThreads = createMemo(() => serverRows() ?? rankLocal(app.sessions.rows(), query()))
  const results = createMemo<Result[]>(() => [
    ...commands().map(command => ({ kind: 'command' as const, command })),
    ...localThreads().map(row => ({ kind: 'thread' as const, row })),
  ])
  const optionId = (result: Result) => result.kind === 'command' ? `palette-command-${result.command.id}` : `palette-thread-${result.row.session_id}`
  const activeOptionId = () => {
    const result = results()[selected()]
    return result ? optionId(result) : undefined
  }
  const close = () => app.ui.setPaletteOpen(false)
  const run = (result: Result | undefined) => {
    if (!result) return
    if (result.kind === 'command') {
      if (result.command.disabled) return
      skipFocusRestore = result.command.id === 'rename-thread' || result.command.id === 'switch-model'
      result.command.run()
    } else {
      app.ui.openThread(result.row.session_id, result.row.profile ?? null)
    }
    close()
  }
  const move = (delta: number) => {
    const length = results().length
    if (length) setSelected(current => (current + delta + length) % length)
  }
  createEffect(() => {
    if (!app.ui.paletteOpen()) return
    focusBeforeOpen = document.activeElement instanceof HTMLElement ? document.activeElement : null
    skipFocusRestore = false
    setQuery(untrack(() => app.ui.paletteSeed()))
    setServerRows(null)
    setSelected(0)
    queueMicrotask(() => input?.focus())
  })
  createEffect(() => {
    const open = app.ui.paletteOpen()
    const q = query()
    const request = ++sequence
    setSelected(0)
    setServerRows(null)
    if (!open || !q.trim()) {
      setSearchSettled(true)
      return
    }
    setSearchSettled(false)
    const timer = window.setTimeout(() => {
      void app.sessions.search(q)
        .then(rows => {
          if (request !== sequence) return
          setServerRows(rows)
          setSearchSettled(true)
        })
        .catch(() => {
          if (request !== sequence) return
          setServerRows([])
          setSearchSettled(true)
        })
    }, 150)
    onCleanup(() => window.clearTimeout(timer))
  })
  createEffect(() => {
    const index = selected()
    results()
    queueMicrotask(() => optionRefs[index]?.scrollIntoView?.({ block: 'nearest' }))
  })

  return <Dialog.Root open={app.ui.paletteOpen()} onOpenChange={open => app.ui.setPaletteOpen(open)}>
    <Dialog.Portal>
      <Dialog.Overlay class="fixed inset-0 z-40 bg-[oklch(0_0_0/0.35)]" />
      <Dialog.Content
        aria-label="Command palette"
        class="fixed left-1/2 top-[14vh] z-50 w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
        onCloseAutoFocus={event => {
          event.preventDefault()
          if (!skipFocusRestore) focusBeforeOpen?.focus()
        }}
        onKeyDown={event => {
          if (event.isComposing) return
          if (event.key === 'ArrowDown') { event.preventDefault(); move(1) }
          if (event.key === 'ArrowUp') { event.preventDefault(); move(-1) }
          if (event.key === 'Enter') { event.preventDefault(); run(results()[selected()]) }
          if (event.key === 'Escape') { event.preventDefault(); close() }
        }}
      >
        <input
          ref={input}
          role="combobox"
          aria-controls="palette-results"
          aria-expanded={app.ui.paletteOpen()}
          aria-activedescendant={activeOptionId()}
          class="w-full bg-transparent px-5 py-4 text-[16px] outline-none placeholder:text-fg-muted"
          placeholder="Search commands and threads"
          value={query()}
          onInput={event => setQuery(event.currentTarget.value)}
        />
        <div id="palette-results" class="max-h-[60vh] overflow-y-auto border-t border-border p-2" role="listbox">
          <For each={results()}>{(result, index) => <button
            ref={element => { optionRefs[index()] = element }}
            type="button"
            role="option"
            id={optionId(result)}
            aria-selected={index() === selected()}
            tabIndex={-1}
            class="flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2 text-left"
            classList={{ 'bg-surface-2': index() === selected(), 'text-fg-subtle': result.kind === 'command' && Boolean(result.command.disabled) }}
            disabled={result.kind === 'command' && Boolean(result.command.disabled)}
            onMouseEnter={() => setSelected(index())}
            onClick={() => run(result)}
          >
            <span class="min-w-0 truncate">{result.kind === 'command' ? result.command.label : result.row.title || 'Untitled thread'}</span>
            <span class="min-w-0 shrink-0 truncate text-[12px] text-fg-muted max-w-[45%]">{result.kind === 'command' ? result.command.detail ?? result.command.hint ?? result.command.disabled ?? '' : [app.profiles.list().length > 1 && result.row.profile ? app.profiles.get(result.row.profile)?.title ?? result.row.profile : null, result.row.preview].filter(Boolean).join(' · ')}</span>
          </button>}</For>
        </div>
        <Show when={results().length === 0 && searchSettled()}><div role="status" class="px-3 py-8 text-center text-fg-muted">No matching commands or threads</div></Show>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}