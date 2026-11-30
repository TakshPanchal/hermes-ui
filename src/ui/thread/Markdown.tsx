import { createEffect, createSignal, onCleanup, type JSX } from 'solid-js'
import { highlightCodeBlocks } from '../../lib/highlight'
import { renderMarkdown } from '../../lib/markdown'
import { toasts } from '../toasts'

const SVG = (path: string) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`
const COPY_ICON = SVG('<rect x="5.5" y="5.5" width="8" height="8" rx="2"/><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 9.5h.5"/>')
const CHECK_ICON = SVG('<path d="m3 8 3 3 7-7"/>')
const CODE_ICON = SVG('<path d="m5.5 4.5-3.5 3.5 3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 3 7 13"/>')

const darkScheme = () => window.matchMedia?.('(prefers-color-scheme: dark)')
const readTheme = (): 'light' | 'dark' => {
  const override = document.documentElement.dataset.theme
  return override === 'dark' || (override !== 'light' && darkScheme()?.matches) ? 'dark' : 'light'
}
const [effectiveTheme, setEffectiveTheme] = createSignal<'light' | 'dark'>('light')
let themeWatchers = 0
let unwatchTheme: VoidFunction | undefined
/** The theme in effect, followed from where CSS reads it (`data-theme` on <html>, else the OS scheme); one watcher serves every mounted Markdown. */
function watchTheme(): () => 'light' | 'dark' {
  if (themeWatchers++ === 0) {
    const sync = () => setEffectiveTheme(readTheme())
    const query = darkScheme()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    query?.addEventListener?.('change', sync)
    sync()
    unwatchTheme = () => {
      observer.disconnect()
      query?.removeEventListener?.('change', sync)
    }
  }
  onCleanup(() => { if (--themeWatchers === 0) unwatchTheme?.() })
  return effectiveTheme
}

/** Wraps each fenced block in a card with its language and a copy button; highlighting later swaps only the inner pre. */
function decorateCodeBlocks(root: HTMLElement): void {
  for (const pre of Array.from(root.querySelectorAll<HTMLElement>('pre'))) {
    const language = Array.from(pre.querySelector('code')?.classList ?? []).find(name => name.startsWith('language-'))?.slice('language-'.length) || 'text'
    const card = document.createElement('div')
    card.className = 'code-card'
    const head = document.createElement('div')
    head.className = 'code-card-head'
    const icon = document.createElement('span')
    icon.innerHTML = CODE_ICON
    const label = document.createElement('span')
    label.textContent = language
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'code-copy'
    copy.dataset.copyCode = ''
    copy.setAttribute('aria-label', 'Copy code')
    copy.innerHTML = COPY_ICON
    head.append(icon, label, copy)
    pre.replaceWith(card)
    card.append(head, pre)
  }
}

export function Markdown(props: { source: string; streaming: boolean }): JSX.Element {
  let root!: HTMLDivElement
  const timers = new Set<number>()
  onCleanup(() => timers.forEach(timer => window.clearTimeout(timer)))
  const theme = watchTheme()
  createEffect(() => {
    root.innerHTML = renderMarkdown(props.source)
    decorateCodeBlocks(root)
    if (props.streaming) return
    // Read after the streaming check: a theme change re-renders finished messages only, so their token colours follow it.
    let stale = false
    onCleanup(() => { stale = true })
    void highlightCodeBlocks(root, theme(), () => stale).catch(() => undefined)
  })
  const onClick = (event: MouseEvent) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-copy-code]')
    const code = button?.closest('.code-card')?.querySelector('pre')?.textContent
    if (!button || code == null) return
    void navigator.clipboard.writeText(code).then(() => {
      button.setAttribute('aria-label', 'Copied')
      button.innerHTML = CHECK_ICON
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        button.setAttribute('aria-label', 'Copy code')
        button.innerHTML = COPY_ICON
      }, 1500)
      timers.add(timer)
    }, () => toasts.error('Could not copy to the clipboard'))
  }
  return <div ref={root} class="md break-words [&_code]:font-mono" onClick={onClick} />
}
