import { createEffect, type JSX } from 'solid-js'
import { highlightCodeBlocks } from '../../lib/highlight'
import { renderMarkdown } from '../../lib/markdown'

export function Markdown(props: { source: string; streaming: boolean }): JSX.Element {
  let root!: HTMLDivElement
  createEffect(() => {
    root.innerHTML = renderMarkdown(props.source)
    if (props.streaming) return
    const theme = document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'
    void highlightCodeBlocks(root, theme).catch(() => undefined)
  })
  return <div ref={root} class="md break-words [&_code]:font-mono [&_pre]:overflow-x-auto" />
}
