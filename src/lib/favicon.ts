const svg = (dot: boolean) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#e8e7e2"/><path d="M9 8v16M23 8v16M9 16h14" stroke="#21211f" stroke-width="3" stroke-linecap="round"/>${dot ? '<circle cx="25" cy="7" r="4" fill="#c24737"/>' : ''}</svg>`)}`

export function setFaviconBadge(on: boolean, doc: Document = document): void {
  let link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) {
    link = doc.createElement('link')
    link.rel = 'icon'
    doc.head.append(link)
  }
  link.href = svg(on)
}
