import type { BundledLanguage, Highlighter } from 'shiki'

let highlighter: Promise<Highlighter> | undefined

function getHighlighter(): Promise<Highlighter> {
  highlighter ??= import('shiki')
    .then(({ createHighlighter }) => createHighlighter({ themes: ['github-light-default', 'github-dark-default'], langs: [] }))
    .catch(error => {
      highlighter = undefined
      throw error
    })
  return highlighter
}

export async function highlightCodeBlocks(root: HTMLElement, theme: 'light' | 'dark'): Promise<void> {
  const instance = await getHighlighter()
  const codeBlocks = Array.from(root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]'))
  await Promise.all(codeBlocks.map(async code => {
    if (code.dataset.highlighted === 'true') return
    const language = Array.from(code.classList).find(name => name.startsWith('language-'))?.slice('language-'.length)
    if (!language) return
    try {
      await instance.loadLanguage(language as BundledLanguage)
      const template = document.createElement('template')
      template.innerHTML = instance.codeToHtml(code.textContent ?? '', {
        lang: language,
        theme: theme === 'light' ? 'github-light-default' : 'github-dark-default',
      })
      const replacement = template.content.firstElementChild
      if (!replacement) return
      replacement.setAttribute('data-highlighted', 'true')
      code.parentElement?.replaceWith(replacement)
    } catch {
      code.dataset.highlighted = 'true'
    }
  }))
}
