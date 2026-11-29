import { Match, onCleanup, onMount, Show, Switch, type JSX } from 'solid-js'
import { AppContext, createApp, useApp } from '../app-context'
import { cwdForNewThread } from '../lib/new-thread-cwd'
import { installGlobalKeys, type KeyMap } from '../lib/keys'
import { type Screen } from '../state/connection'
import { visibleOrder } from '../state/sessions'
import { FullPage, ReconnectBar } from './FullPage'
import { NewThread } from './NewThread'
import { Sidebar } from './sidebar/Sidebar'
import { ToastRegion, toasts } from './toasts'
import { Palette } from './palette/Palette'
import { ThreadView } from './thread/ThreadView'
function AppScreen(): JSX.Element {
  const app = useApp()
  const activeId = () => {
    const view = app.ui.view()
    return view.kind === 'thread' ? view.sessionId : null
  }
  const currentCwd = () => cwdForNewThread(app.ui.view(), app.threads)
  const move = (distance: number) => {
    const order = visibleOrder(app.sessions.groups(), app.ui.collapsedGroups())
    if (!order.length) return
    const current = activeId()
    const index = current ? order.indexOf(current) : -1
    const nextIndex = index < 0 ? distance > 0 ? 0 : order.length - 1 : (index + distance + order.length) % order.length
    app.ui.openThread(order[nextIndex]!)
  }
  onMount(() => {
    const keys: KeyMap = {
      'mod+k': () => app.ui.setPaletteOpen(!app.ui.paletteOpen()),
      'mod+n': () => app.ui.openNew(currentCwd()),
      'mod+b': () => app.ui.toggleSidebar(),
      'mod+shift+[': () => move(-1),
      'mod+shift+]': () => move(1),
      f2: () => {
        const sessionId = activeId()
        if (sessionId) window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId } }))
      },
      escape: () => {
        if (app.ui.paletteOpen()) {
          app.ui.setPaletteOpen(false)
          return
        }
        const id = activeId()
        if (id && app.threads.status(id) === 'working') {
          void app.threads.interrupt(id).catch(error => toasts.error(error instanceof Error ? error.message : String(error)))
        }
      },
    }
    for (let index = 0; index < 9; index += 1) {
      keys[`mod+${index + 1}`] = () => {
        const id = visibleOrder(app.sessions.groups(), app.ui.collapsedGroups())[index]
        if (id) app.ui.openThread(id)
      }
    }
    onCleanup(installGlobalKeys(keys))
  })
  const threadView = () => {
    const view = app.ui.view()
    return view.kind === 'thread' ? view : null
  }
  const newView = () => {
    const view = app.ui.view()
    return view.kind === 'new' ? view : null
  }
  return <div class="flex h-full bg-bg text-fg">
    <Sidebar />
    <main class="relative flex min-w-0 flex-1 flex-col">
      <ReconnectBar status={app.connection.status()} health={app.connection.health()} />
      <Switch>
        <Match when={threadView()}>{view => <ThreadView sessionId={view().sessionId} />}</Match>
        <Match when={newView()}>{view => <NewThread cwd={view().cwd} />}</Match>
      </Switch>
    </main>
    <Palette />
    <ToastRegion />
  </div>
}

export function App(): JSX.Element {
  const app = createApp()
  onCleanup(() => {
    app.client.close()
    app.threads.dispose()
    app.sessions.dispose()
    app.connection.dispose()
    app.attention.dispose()
  })
  return <AppContext.Provider value={app}><Show when={app.connection.screen() === 'app'} fallback={<FullPage screen={app.connection.screen() as Exclude<Screen, 'app'>} health={app.connection.health()} />}><AppScreen /></Show></AppContext.Provider>
}
