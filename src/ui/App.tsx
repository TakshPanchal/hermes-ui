import { createEffect, Match, on, onCleanup, onMount, Show, Switch, type JSX } from 'solid-js'
import { AppContext, createApp, useApp } from '../app-context'
import { cwdForNewThread } from '../lib/new-thread-cwd'
import { installGlobalKeys, type KeyMap } from '../lib/keys'
import { type Screen } from '../state/connection'
import { FullPage, ReconnectBar } from './FullPage'
import { Icon } from './Icon'
import { NewThread } from './NewThread'
import { SectionView } from './sections/SectionView'
import { currentProfile, sidebarOrder, waitingOrder } from './sidebar/roster'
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
  const openId = (sessionId: string) => app.ui.openThread(sessionId, app.sessions.row(sessionId)?.profile ?? null)
  const step = (order: string[], distance: number) => {
    if (!order.length) return
    const current = activeId()
    const index = current ? order.indexOf(current) : -1
    const nextIndex = index < 0 ? distance > 0 ? 0 : order.length - 1 : (index + distance + order.length) % order.length
    openId(order[nextIndex]!)
  }
  onMount(() => {
    const keys: KeyMap = {
      'mod+k': () => app.ui.setPaletteOpen(!app.ui.paletteOpen()),
      'mod+n': () => app.ui.openNew(currentCwd(), currentProfile(app)),
      'mod+b': () => app.ui.toggleSidebar(),
      'mod+j': () => step(waitingOrder(app).map(row => row.session_id), 1),
      'mod+shift+[': () => step(sidebarOrder(app), -1),
      'mod+shift+]': () => step(sidebarOrder(app), 1),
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
        const id = sidebarOrder(app)[index]
        if (id) openId(id)
      }
    }
    onCleanup(installGlobalKeys(keys))
  })
  /** A thread addressed without its profile (an old link) waits for the listing that names its profile. */
  const threadView = () => {
    const view = app.ui.view()
    if (view.kind !== 'thread') return null
    return view.profile !== null || app.sessions.hydrated() || app.sessions.loadError() ? view : null
  }
  const newView = () => {
    const view = app.ui.view()
    return view.kind === 'new' ? view : null
  }
  const sectionView = () => {
    const view = app.ui.view()
    return view.kind === 'section' ? view : null
  }
  const waiting = () => waitingOrder(app).length
  let showSidebar: HTMLButtonElement | undefined
  createEffect(on(app.ui.sidebarOverlay, (open, wasOpen) => {
    if (open || !wasOpen) return
    queueMicrotask(() => {
      const focused = document.activeElement
      if (!focused || focused === document.body || focused.closest('aside[aria-label="Agents and threads"]')) showSidebar?.focus()
    })
  }, { defer: true }))
  return <div class="flex h-full bg-bg text-fg">
    <Sidebar />
    <main data-sidebar={app.ui.sidebarCollapsed() ? 'collapsed' : 'open'} inert={app.ui.sidebarOverlay()} class="group/main relative flex min-w-0 flex-1 flex-col">
      <Show when={app.ui.sidebarCollapsed()}>
        <button ref={showSidebar} type="button" class="absolute left-3 top-2.5 z-10 inline-flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg md:hidden" aria-label={waiting() > 0 ? `Show sidebar, ${waiting()} waiting on you` : 'Show sidebar'} title="Show sidebar" onClick={() => app.ui.toggleSidebar()}>
          <Icon name="sidebar" />
          <Show when={waiting() > 0}><span aria-hidden="true" class="absolute right-1 top-1 h-2 w-2 rounded-full bg-ink ring-2 ring-bg" /></Show>
        </button>
      </Show>
      <ReconnectBar status={app.connection.status()} health={app.connection.health()} />
      <Switch>
        <Match when={threadView()}>{view => <ThreadView sessionId={view().sessionId} />}</Match>
        <Match when={newView()}>{view => <NewThread cwd={view().cwd} profile={view().profile ?? app.profiles.defaultName()} />}</Match>
        <Match when={sectionView()}>{view => <SectionView section={view().section} profile={view().profile} />}</Match>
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
    app.profiles.dispose()
    app.connection.dispose()
    app.attention.dispose()
  })
  return <AppContext.Provider value={app}><Show when={app.connection.screen() === 'app'} fallback={<FullPage screen={app.connection.screen() as Exclude<Screen, 'app'>} health={app.connection.health()} />}><AppScreen /></Show></AppContext.Provider>
}
