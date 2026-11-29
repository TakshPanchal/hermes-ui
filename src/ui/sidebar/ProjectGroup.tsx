import { Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { displayPath, type ProjectGroup as Group } from '../../state/sessions'
import { Icon } from '../Icon'
import { ThreadList } from './ThreadList'

export function ProjectGroup(props: { group: Group; order: string[]; showShortcut: boolean; onDelete: (id: string) => void }): JSX.Element {
  const app = useApp()
  const collapsed = () => app.ui.collapsedGroups().has(props.group.key)

  return <section class="px-2 pb-2">
    <button aria-expanded={!collapsed()} title={props.group.cwd ? displayPath(props.group.cwd) : undefined} class="group/head flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-fg hover:bg-surface" onClick={() => app.ui.toggleGroup(props.group.key)}>
      <Icon name="folder" class="shrink-0 text-fg-muted" />
      <span class="min-w-0 flex-1 truncate font-medium">{props.group.label}</span>
      <Show when={collapsed()}><span class="text-[12px] tabular-nums text-fg-subtle">{props.group.rows.length}</span></Show>
      <Icon name="chevron" class={`shrink-0 text-fg-subtle transition-transform duration-150 ${collapsed() ? '-rotate-90' : 'opacity-0 group-hover/head:opacity-100 group-focus-visible/head:opacity-100'}`} />
    </button>
    <Show when={!collapsed()}>
      <div class="pl-4">
        <ThreadList rows={props.group.rows} order={props.order} showShortcut={props.showShortcut} onDelete={props.onDelete} />
      </div>
    </Show>
  </section>
}