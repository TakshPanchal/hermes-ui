import * as DropdownMenu from '@kobalte/core/dropdown-menu'
import { createSignal, onCleanup, onMount, Show, type JSX } from 'solid-js'
import type { App } from '../../app-context'
import { sidebarOrder } from './roster'
import type { SessionRow } from '../../state/types'
import { Icon } from '../Icon'
import { toasts } from '../toasts'
import type { RowModel } from './row-model'
import { StatusGlyph } from './StatusGlyph'

const menuItem = 'menu-item flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-1.5 text-left outline-none data-[highlighted]:bg-surface-2 data-[disabled]:cursor-default data-[disabled]:text-fg-subtle'
const menuIcon = 'shrink-0 text-fg-muted'

export function deleteWithUndo(app: App, sessionId: string): void {
  const next = sidebarOrder(app).find(candidate => candidate !== sessionId)
  app.sessions.hide(sessionId)
  const view = app.ui.view()
  if (view.kind === 'thread' && view.sessionId === sessionId) {
    if (next) app.ui.openThread(next, app.sessions.row(next)?.profile ?? null)
    else app.ui.openNew(null)
  }
  toasts.undo('Thread deleted', {
    onUndo: () => app.sessions.unhide(sessionId),
    onExpire: () => {
      void app.threads.remove(sessionId).then(
        () => app.sessions.drop(sessionId),
        (error: unknown) => {
          app.sessions.unhide(sessionId)
          toasts.error(error instanceof Error ? error.message : 'Could not delete thread')
        },
      )
    },
  })
}

export function ThreadRow(props: {
  row: SessionRow
  model: RowModel
  active?: boolean
  /** Swap the age for the ⌘1–9 shortcut while the modifier is held. */
  showShortcut?: boolean
  archived?: boolean
  onOpen: () => void
  onRename: (title: string) => void
  onBranch?: () => void
  onArchive: (archived: boolean) => void
  onDelete: () => void
}): JSX.Element {
  const [editing, setEditing] = createSignal(false)
  const [actionsOpen, setActionsOpen] = createSignal(false)
  const [title, setTitle] = createSignal(props.row.title)
  let input: HTMLInputElement | undefined
  let rowButton: HTMLButtonElement | undefined
  let renamePending = false
  const displayTitle = () => props.row.title.trim() || props.row.preview?.trim() || 'Untitled thread'
  const focusInput = () => {
    input?.focus()
    input?.select()
  }
  const returnFocusToRow = () => queueMicrotask(() => rowButton?.focus())
  const startRename = () => {
    setTitle(props.row.title)
    setEditing(true)
    queueMicrotask(focusInput)
  }
  const startMenuRename = () => {
    renamePending = true
    startRename()
  }
  const onRenameRequest = (event: Event) => {
    if ((event as CustomEvent<{ sessionId: string }>).detail?.sessionId === props.row.session_id) startRename()
  }
  onMount(() => window.addEventListener('hermes-ui:rename', onRenameRequest))
  onCleanup(() => window.removeEventListener('hermes-ui:rename', onRenameRequest))
  const save = () => {
    if (!editing()) return
    const next = title().trim()
    if (next && next !== props.row.title.trim()) props.onRename(next)
    setEditing(false)
  }

  return <div data-testid="thread-row" data-session-id={props.row.session_id} class={`group relative rounded-lg ${props.model.glyph === 'needs-you' ? 'outline outline-1 outline-ink' : ''}`}>
    <button
      ref={rowButton}
      aria-current={props.active ? 'page' : undefined}
      title={props.model.detail}
      class={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface ${props.active ? 'bg-surface' : ''}`}
      onClick={props.onOpen}
      onDblClick={startRename}
      onKeyDown={event => {
        if (event.key === 'F2') {
          event.preventDefault()
          startRename()
        }
      }}
    >
      <span class="flex w-3 shrink-0 justify-center"><StatusGlyph glyph={props.model.glyph} /></span>
      <span class={`min-w-0 flex-1 group-hover:pr-7 group-focus-within:pr-7 ${actionsOpen() ? 'pr-7' : ''}`}>
        <Show when={!editing()}><span class="block truncate">{displayTitle()}</span></Show>
      </span>
      <Show when={!actionsOpen()}>
        <Show when={props.showShortcut && props.model.shortcut} fallback={<span class={`shrink-0 text-[12px] tabular-nums group-hover:hidden group-focus-within:hidden ${props.active ? 'text-fg-muted' : 'text-fg-subtle'}`}>{props.model.age}</span>}>
          <kbd class="shrink-0 text-[12px] text-fg-muted group-hover:hidden group-focus-within:hidden">{props.model.shortcut}</kbd>
        </Show>
      </Show>
    </button>
    <Show when={editing()}>
      <input
        ref={input}
        class="absolute left-1.5 right-2 top-1 rounded-md border border-border bg-bg px-1 py-0.5 outline-none"
        value={title()}
        onInput={event => setTitle(event.currentTarget.value)}
        onClick={event => event.stopPropagation()}
        onDblClick={event => event.stopPropagation()}
        onBlur={save}
        onKeyDown={event => {
          event.stopPropagation()
          if (event.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            save()
            returnFocusToRow()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setTitle(props.row.title)
            setEditing(false)
            returnFocusToRow()
          }
        }}
      />
    </Show>
    {/* Opens with the menu; closes once the menu has unmounted, so the age does not reappear under the fading trigger. */}
    <DropdownMenu.Root onOpenChange={open => open && setActionsOpen(true)}>
      <DropdownMenu.Trigger class="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-fg-muted opacity-0 transition-opacity hover:bg-surface-2 hover:text-fg group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 data-[actions-open]:opacity-100" data-actions-open={actionsOpen() ? '' : undefined} aria-label="Thread actions" onClick={event => event.stopPropagation()}><Icon name="more" /></DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content class="menu-content min-w-40 rounded-xl border border-border bg-surface p-1.5 shadow-lg outline-none" onCloseAutoFocus={event => {
          setActionsOpen(false)
          if (!renamePending) return
          event.preventDefault()
          setTimeout(() => {
            renamePending = false
            focusInput()
          }, 0)
        }}>
          <DropdownMenu.Item class={menuItem} onSelect={startMenuRename}><Icon name="pen" class={menuIcon} />Rename</DropdownMenu.Item>
          <Show when={props.onBranch}><DropdownMenu.Item class={menuItem} title={props.model.canDelete ? 'Copy this thread into a new one' : 'Stop the turn first'} disabled={!props.model.canDelete} onSelect={() => props.onBranch?.()}><Icon name="branch" class={menuIcon} />Branch</DropdownMenu.Item></Show>
          <DropdownMenu.Item class={menuItem} disabled={!props.archived && !props.model.canDelete} onSelect={() => props.onArchive(!props.archived)}><Icon name="archive" class={menuIcon} />{props.archived ? 'Unarchive' : 'Archive'}</DropdownMenu.Item>
          <DropdownMenu.Item class={menuItem} title={props.model.canDelete ? 'Delete thread' : 'Stop the turn first'} disabled={!props.model.canDelete} onSelect={props.onDelete}><Icon name="trash" class={menuIcon} />Delete</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    <button class="sr-only" title={props.model.canDelete ? 'Delete thread' : 'Stop the turn first'} disabled={!props.model.canDelete} onClick={props.onDelete}>Delete</button>
  </div>
}