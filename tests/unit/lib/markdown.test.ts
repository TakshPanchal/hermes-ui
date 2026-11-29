import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../../../src/lib/markdown'

describe('renderMarkdown', () => {
  it('renders GFM safely and hardens links', () => {
    const html = renderMarkdown('[site](https://example.test)\n\n<script>alert(1)</script>')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noreferrer noopener"')
    expect(html).not.toContain('<script>')
  })

  it('removes style-based and URL-based payloads', () => {
    const html = renderMarkdown('<style>body { display: none }</style><img src=x onerror=alert(1) style="display:block"><a href="javascript:alert(1)">bad</a>')
    expect(html).not.toContain('<style')
    expect(html).not.toContain('style=')
    expect(html).not.toContain('onerror=')
    expect(html).not.toContain('javascript:')
  })

  it('allows only local data and blob image sources', () => {
    const html = renderMarkdown('![remote](https://example.test/image.png) ![data](data:image/png;base64,AAAA) ![blob](blob:https://localhost/image)')
    expect(html).not.toContain('https://example.test/image.png')
    expect(html).toContain('data:image/png;base64,AAAA')
    expect(html).toContain('blob:https://localhost/image')
  })

  it('removes remote sources from raw HTML resource elements', () => {
    const remote = 'https://beacon.test/track'
    const html = renderMarkdown([
      `<img src="${remote}" srcset="${remote} 1x">`,
      `<picture><source srcset="${remote}"><img src="${remote}"></picture>`,
      `<video src="${remote}" poster="${remote}"></video><audio src="${remote}"></audio><track src="${remote}">`,
      `<table background="${remote}"><tr><td>table</td></tr></table>`,
      `<svg><image href="${remote}" xlink:href="${remote}"></image></svg>`,
      `<math><mtext xlink:href="${remote}">math</mtext></math>`,
      `<input type="image" src="${remote}">`,
    ].join('\n'))

    expect(html).not.toContain(remote)
  })

  it('keeps relative links while stripping unsafe URL schemes', () => {
    const html = renderMarkdown([
      '[docs](docs/readme.md) [page](page2.html) [nested](foo/bar)',
      '<a href="javascript:alert(1)">one</a>',
      '<a href="JaVaScRiPt:alert(1)">two</a>',
      '<a href="java&#x09;script:alert(1)">three</a>',
      '<a href="vbscript:msgbox(1)">four</a>',
      '<a href="data:text/html,boom">five</a>',
      '',
      '```ts',
      'const value = 1',
      '```',
    ].join('\n'))

    expect(html).toContain('href="docs/readme.md"')
    expect(html).toContain('href="page2.html"')
    expect(html).toContain('href="foo/bar"')
    expect(html).toContain('class="language-ts"')
    expect(html).not.toMatch(/href="(?:javascript|vbscript|data:)/i)
  })
})
