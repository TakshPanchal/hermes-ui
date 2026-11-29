import { For, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { IS_MAC } from '../../lib/keys'
import type { ProjectGroup as Group } from '../../state/sessions'
import { toasts } from '../toasts'
import { rowModel } from './row-model'
import { ThreadRow } from './ThreadRow'

export function ProjectGroup(props: { group: Group; order: string[]; now: number; onDelete: (id: string) => void }): JSX.Element {
  const app = useApp()
  const collapsed = () => app.ui.collapsedGroups().has(props.group.key)

  return <section class="px-2 py-1">
    <button aria-expanded={!collapsed()} class="flex w-full items-center gap-2 px-1 py-1 text-left text-xs text-fg-muted" onClick={() => app.ui.toggleGroup(props.group.key)}>
      <span class="shrink-0 font-medium text-fg">{props.group.label}</span>
      <Show when={props.group.cwd}><span class="min-w-0 flex-1 truncate text-fg-muted">{props.group.cwd}</span></Show>
      <Show when={collapsed()}><span class="ml-auto">{props.group.rows.length}</span></Show>
    </button>
    <Show when={!collapsed()}>
      <div class="flex flex-col gap-px">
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
            onOpen={() => {
              app.sessions.clearUnreadAway(row.session_id)
              app.ui.openThread(row.session_id)
            }}
            onRename={title => {
              void app.threads.rename(row.session_id, title).catch((error: unknown) => toasts.error(error instanceof Error ? error.message : 'Could not rename thread'))
            }}
            onDelete={() => props.onDelete(row.session_id)}
          />
        }}</For>
      </div>
    </Show>
  </section>
}
