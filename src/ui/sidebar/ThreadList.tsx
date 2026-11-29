import { For, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { IS_MAC } from '../../lib/keys'
import type { SessionRow } from '../../state/types'
import { toasts } from '../toasts'
import { branchThread } from '../thread-actions'
import { setThreadArchived } from './archive'
import { rowModel } from './row-model'
import { ThreadRow } from './ThreadRow'

/** Thread rows of one sidebar section. `order` is the ⌘1–9 order; rows outside it get no shortcut. */
export function ThreadList(props: { rows: SessionRow[]; order: string[]; showShortcut: boolean; onDelete: (id: string) => void }): JSX.Element {
  const app = useApp()
  const isActive = (sessionId: string) => {
    const view = app.ui.view()
    return view.kind === 'thread' && view.sessionId === sessionId
  }

  return <div class="flex flex-col gap-0.5">
    <For each={props.rows}>{row => {
      const model = () => rowModel({
        row,
        thread: app.threads.get(row.session_id),
        liveRunning: app.sessions.isRunning(row.session_id),
        unreadAway: app.sessions.isUnreadAway(row.session_id),
        index: props.order.indexOf(row.session_id),
        nowMs: app.sessions.now(),
        isMac: IS_MAC,
      })
      return <ThreadRow
        row={row}
        model={model()}
        active={isActive(row.session_id)}
        showShortcut={props.showShortcut}
        archived={app.sessions.isArchived(row.session_id)}
        onOpen={() => {
          app.sessions.clearUnreadAway(row.session_id)
          app.ui.openThread(row.session_id)
        }}
        onRename={title => {
          void app.threads.rename(row.session_id, title).catch((error: unknown) => toasts.error(error instanceof Error ? error.message : 'Could not rename thread'))
        }}
        onArchive={archived => setThreadArchived(app, row.session_id, archived)}
        onBranch={() => void branchThread(app, row.session_id)}
        onDelete={() => props.onDelete(row.session_id)}
      />
    }}</For>
  </div>
}
