import DOMPurify from 'dompurify'
import { marked } from 'marked'

export function renderMarkdown(src: string): string {
  const dirty = marked.parse(src, { gfm: true, breaks: false, async: false })
  const container = document.createElement('div')
  container.innerHTML = DOMPurify.sanitize(dirty, {
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
    FORBID_TAGS: ['picture', 'source', 'video', 'audio', 'track', 'svg', 'math', 'input', 'image', 'iframe', 'object', 'embed', 'form', 'style'],
    FORBID_ATTR: ['srcset', 'poster', 'background', 'xlink:href', 'ping', 'style'],
  })
  for (const image of container.querySelectorAll('img')) {
    const source = image.getAttribute('src')
    if (source && !source.startsWith('data:') && !source.startsWith('blob:')) image.removeAttribute('src')
  }
  for (const link of container.querySelectorAll('a')) {
    link.target = '_blank'
    link.rel = 'noreferrer noopener'
  }
  return container.innerHTML
}
