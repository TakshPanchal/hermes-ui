import type { JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { IS_MAC } from '../../lib/keys'
import type { SessionRow } from '../../state/types'
import { Keyed } from '../Keyed'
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
    <Keyed each={props.rows} by={row => row.session_id}>{row => {
      const id = row().session_id
      const model = () => rowModel({
        row: row(),
        thread: app.threads.get(id),
        liveRunning: app.sessions.isRunning(id),
        liveWaiting: app.sessions.liveStatus(id) === 'waiting',
        unreadAway: app.sessions.isUnreadAway(id),
        index: props.order.indexOf(id),
        nowMs: app.sessions.now(),
        isMac: IS_MAC,
      })
      return <ThreadRow
        row={row()}
        model={model()}
        active={isActive(id)}
        showShortcut={props.showShortcut}
        archived={app.sessions.isArchived(id)}
        onOpen={() => {
          app.sessions.clearUnreadAway(id)
          app.ui.openThread(id, row().profile ?? null)
        }}
        onRename={title => {
          void app.threads.rename(id, title).catch((error: unknown) => toasts.error(error instanceof Error ? error.message : 'Could not rename thread'))
        }}
        onArchive={archived => setThreadArchived(app, id, archived)}
        onBranch={() => void branchThread(app, id)}
        onDelete={() => props.onDelete(id)}
      />
    }}</Keyed>
  </div>
}
