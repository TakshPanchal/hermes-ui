import { For, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { IS_MAC } from '../../lib/keys'
import { displayPath, type ProjectGroup as Group } from '../../state/sessions'
import { toasts } from '../toasts'
import { branchThread } from '../thread-actions'
import { rowModel } from './row-model'
import { ThreadRow } from './ThreadRow'

export function ProjectGroup(props: { group: Group; order: string[]; now: number; onDelete: (id: string) => void }): JSX.Element {
  const app = useApp()
  const collapsed = () => app.ui.collapsedGroups().has(props.group.key)
  const isActive = (sessionId: string) => {
    const view = app.ui.view()
    return view.kind === 'thread' && view.sessionId === sessionId
  }

  return <section class="px-2 pb-2">
    <button aria-expanded={!collapsed()} title={props.group.cwd ? displayPath(props.group.cwd) : undefined} class="flex w-full items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-fg-subtle hover:text-fg-muted" onClick={() => app.ui.toggleGroup(props.group.key)}>
      <span class="min-w-0 flex-1 truncate font-medium text-fg-muted">{props.group.label}</span>
      <Show when={collapsed()}><span>{props.group.rows.length}</span></Show>
    </button>
    <Show when={!collapsed()}>
      <div class="flex flex-col gap-0.5">
        <For each={props.group.rows}>{row => {
          const model = () => rowModel({
            row,
            thread: app.threads.get(row.session_id),
            liveRunning: app.sessions.isRunning(row.session_id),
            unreadAway: app.sessions.isUnreadAway(row.session_id),
            index: props.order.indexOf(row.session_id),
            nowMs: props.now,
            isMac: IS_MAC,
          })
          return <ThreadRow
            row={row}
            model={model()}
            active={isActive(row.session_id)}
            onOpen={() => {
              app.sessions.clearUnreadAway(row.session_id)
              app.ui.openThread(row.session_id)
            }}
            onRename={title => {
              void app.threads.rename(row.session_id, title).catch((error: unknown) => toasts.error(error instanceof Error ? error.message : 'Could not rename thread'))
            }}
            onBranch={() => void branchThread(app, row.session_id)}
            onDelete={() => props.onDelete(row.session_id)}
          />
        }}</For>
      </div>
    </Show>
  </section>
}