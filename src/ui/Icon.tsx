import type { JSX } from 'solid-js'

export type IconName = 'plus' | 'search' | 'paperclip' | 'send' | 'stop' | 'chevron' | 'more' | 'x' | 'check' | 'copy' | 'retry' | 'pen' | 'arrow-up' | 'branch' | 'folder' | 'archive' | 'trash' | 'skills' | 'clock' | 'board' | 'memory' | 'gear' | 'panel' | 'sidebar' | 'file' | 'agents'

export function Icon(props: { name: IconName; class?: string }): JSX.Element {
  const paths: Record<IconName, JSX.Element> = {
    plus: <path d="M8 3v10M3 8h10" />,
    search: <><circle cx="6.5" cy="6.5" r="3.5" /><path d="m9 9 4 4" /></>,
    paperclip: <path d="m6 8 4.5-4.5a2 2 0 1 1 2.8 2.8L7.4 12.2a3 3 0 1 1-4.2-4.2l6-6" />,
    send: <path d="m2 2 12 6-12 6 2.5-6L2 2Zm2.5 6H10" />,
    stop: <rect x="3" y="3" width="10" height="10" rx="1" />,
    chevron: <path d="m5 6 3 3 3-3" />,
    more: <path d="M3 8h.01M8 8h.01M13 8h.01" stroke-width="2" stroke-linecap="round" />,
    x: <path d="m4 4 8 8m0-8-8 8" />,
    check: <path d="m3 8 3 3 7-7" />,
    copy: <><rect x="5.5" y="5.5" width="8" height="8" rx="2" /><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 9.5h.5" /></>,
    retry: <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.5h-2.5" />,
    pen: <path d="M10.5 2.5 13.5 5.5 6 13H3v-3l7.5-7.5ZM9 4l3 3" />,
    'arrow-up': <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />,
    branch: <><circle cx="4.5" cy="3.5" r="1.5" /><circle cx="4.5" cy="12.5" r="1.5" /><path d="M4.5 5v6" /><g class="icon-fork"><path pathLength="1" d="M4.5 11C8 9.5 11.5 10 11.5 7.5" /><circle cx="11.5" cy="6" r="1.5" /></g></>,
    folder: <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />,
    archive: <><rect class="icon-lid" x="2" y="3" width="12" height="3" rx="1" /><path d="M3 6v6.5A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5V6M6.5 9h3" /></>,
    trash: <><path class="icon-lid" d="M2.5 4.5h11M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5" /><path d="m4 4.5.7 8.6A1.5 1.5 0 0 0 6.2 14.5h3.6a1.5 1.5 0 0 0 1.5-1.4l.7-8.6M6.75 7.5v4M9.25 7.5v4" /></>,
    skills: <path d="M8 2 9.5 6.5 14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5L8 2Z" />,
    clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></>,
    board: <><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M6 2.5v11M10 2.5v11" /></>,
    memory: <path d="M3.5 2.5h7a2 2 0 0 1 2 2v9h-8a1 1 0 0 1-1-1v-10ZM3.5 11.5h9M6 5.5h4" />,
    gear: <><circle cx="8" cy="8" r="2" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" /></>,
    panel: <><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M10 2.5v11" /></>,
    sidebar: <><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M6 2.5v11" /></>,
    file: <path d="M4 1.5h5l3 3v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1ZM9 1.5v3h3M5.5 8.5h5M5.5 11h3" />,
    agents: <><circle cx="6" cy="5.5" r="2.5" /><path d="M1.5 13.5a4.5 4.5 0 0 1 9 0M10.5 3.2a2.5 2.5 0 0 1 0 4.6M12 9.3a4.5 4.5 0 0 1 2.5 4.2" /></>,
  }
  return <svg class={props.class} data-icon={props.name} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{paths[props.name]}</svg>
}