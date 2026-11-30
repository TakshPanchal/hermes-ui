import { For, Show, createSignal, type JSX } from 'solid-js'
import { useApp } from '../app-context'
import { displayPath, projectLabels } from '../state/sessions'
import { Avatar } from './Avatar'
import { Composer } from './composer/Composer'

export function NewThread(props: { cwd: string | null; profile: string }): JSX.Element {
  const app = useApp()
  const [cwd, setCwd] = createSignal(props.cwd ?? '')
  const profile = () => app.profiles.get(props.profile)
  const title = () => profile()?.title ?? props.profile
  const recent = () => app.sessions.recentCwds(8, props.profile)
  const labels = () => projectLabels(recent())
  return <section class="flex min-h-0 flex-1 flex-col">
    <div class="mx-auto flex w-full max-w-[768px] flex-1 flex-col justify-center px-6">
      <div class="flex flex-col items-center gap-3 text-center">
        <Avatar profile={profile()} name={props.profile} size={56} />
        <h1 class="text-[28px] font-medium tracking-tight">What should {title()} work on?</h1>
        <Show when={profile()?.description}>{description => <p class="max-w-[52ch] text-[15px] text-fg-muted">{description()}</p>}</Show>
      </div>
      <Show when={app.profiles.list().length > 1}>
        <div role="radiogroup" aria-label="Agent" class="mt-6 flex flex-wrap justify-center gap-2">
          <For each={app.profiles.list()}>{candidate => <button
            type="button"
            role="radio"
            aria-checked={candidate.name === props.profile}
            class={`inline-flex max-w-full items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-[13px] ${candidate.name === props.profile ? 'border-ink text-fg' : 'border-border text-fg-muted hover:bg-surface hover:text-fg'}`}
            onClick={() => app.ui.openNew(cwd().trim() || null, candidate.name)}
          ><Avatar profile={candidate} name={candidate.name} size={22} /><span class="truncate">{candidate.title}</span></button>}</For>
        </div>
      </Show>
      <div class="mt-6 flex flex-wrap justify-center gap-2"><For each={recent()}>{path => <button type="button" title={displayPath(path)} class={`max-w-full truncate rounded-full border px-3.5 py-1.5 text-[13px] ${cwd() === path ? 'border-ink text-fg' : 'border-border text-fg-muted hover:bg-surface hover:text-fg'}`} onClick={() => setCwd(path)}>{labels().get(path) ?? path}</button>}</For></div>
      <label class="mx-auto mt-6 flex w-full max-w-[560px] flex-col gap-1.5 text-[13px] text-fg-muted">Project path<input class="rounded-full border border-field-border bg-field px-4 py-2 font-mono text-[13px] text-fg outline-none focus:border-fg-subtle" value={cwd()} placeholder="/path/to/project" onInput={event => setCwd(event.currentTarget.value)} /></label>
    </div>
    <Show when={props.profile} keyed>{name => <Composer mode="new" cwd={cwd().trim() || null} profile={name} />}</Show>
  </section>
}
