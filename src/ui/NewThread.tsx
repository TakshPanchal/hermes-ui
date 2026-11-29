import { For, createSignal, type JSX } from 'solid-js'
import { useApp } from '../app-context'
import { Composer } from './composer/Composer'

export function NewThread(props: { cwd: string | null }): JSX.Element {
  const app = useApp()
  const [cwd, setCwd] = createSignal(props.cwd ?? '')
  return <section class="flex min-h-0 flex-1 flex-col">
    <div class="mx-auto flex w-full max-w-[72ch] flex-1 flex-col justify-center px-6">
      <h1 class="text-[15px] font-semibold">New thread</h1>
      <p class="mt-1 text-fg-muted">Choose a project or enter its path.</p>
      <div class="mt-5 flex flex-wrap gap-2"><For each={app.sessions.recentCwds(8)}>{recent => <button type="button" class="rounded-md border border-border px-2 py-1 text-left hover:bg-surface" onClick={() => setCwd(recent)}>{recent}</button>}</For></div>
      <label class="mt-5 flex flex-col gap-1 text-fg-muted">Project path<input class="rounded-md border border-border bg-surface px-2 py-1 text-fg" value={cwd()} onInput={event => setCwd(event.currentTarget.value)} /></label>
    </div>
    <Composer mode="new" cwd={cwd().trim() || null} />
  </section>
}
