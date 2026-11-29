import { For, createSignal, type JSX } from 'solid-js'
import { useApp } from '../app-context'
import { displayPath, projectLabels } from '../state/sessions'
import { Composer } from './composer/Composer'

export function NewThread(props: { cwd: string | null }): JSX.Element {
  const app = useApp()
  const [cwd, setCwd] = createSignal(props.cwd ?? '')
  const recent = () => app.sessions.recentCwds(8)
  const labels = () => projectLabels(recent())
  return <section class="flex min-h-0 flex-1 flex-col">
    <div class="mx-auto flex w-full max-w-[768px] flex-1 flex-col justify-center px-6">
      <h1 class="text-center text-[28px] font-medium tracking-tight">Where should we work?</h1>
      <div class="mt-6 flex flex-wrap justify-center gap-2"><For each={recent()}>{path => <button type="button" title={displayPath(path)} class={`max-w-full truncate rounded-full border px-3.5 py-1.5 text-[13px] ${cwd() === path ? 'border-ink text-fg' : 'border-border text-fg-muted hover:bg-surface hover:text-fg'}`} onClick={() => setCwd(path)}>{labels().get(path) ?? path}</button>}</For></div>
      <label class="mx-auto mt-6 flex w-full max-w-[560px] flex-col gap-1.5 text-[13px] text-fg-muted">Project path<input class="rounded-full border border-field-border bg-field px-4 py-2 font-mono text-[13px] text-fg outline-none focus:border-fg-subtle" value={cwd()} placeholder="/path/to/project" onInput={event => setCwd(event.currentTarget.value)} /></label>
    </div>
    <Composer mode="new" cwd={cwd().trim() || null} />
  </section>
}
