import { expect, test, type Locator, type Page } from '@playwright/test'
import snapshot from '../fixtures/gateway/resume-snapshot.json' with { type: 'json' }

async function dragFromStart(page: Page, paragraph: Locator, target: Locator) {
  const [start, end] = await Promise.all([paragraph.boundingBox(), target.boundingBox()])
  if (!start || !end) throw new Error('Selection endpoints are not visible')
  await page.mouse.move(start.x + 1, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 12 })
  await page.mouse.up()
}

for (const width of [1280, 390]) {
  test(`dragging across replies into the composer copies only transcript text at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: 840 })
    await page.emulateMedia({ colorScheme: width === 1280 ? 'dark' : 'light' })
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const messages = [
      { role: 'assistant', content: 'First reply.', message_uid: 'first' },
      { role: 'user', content: 'And next?', message_uid: 'question' },
      { role: 'assistant', content: 'Edit `Sidebar`/`ThreadView` now.', message_uid: 'last' },
    ]
    await page.routeWebSocket('**/api/ws', socket => {
      socket.onMessage(frame => {
        const { id, method } = JSON.parse(frame.toString())
        const result = method === 'session.resume' ? { ...snapshot, messages, message_count: messages.length }
          : method === 'profiles.list' ? { profiles: [{ name: 'default' }], default_profile: 'default' }
          : method === 'model.options' ? { providers: [] }
          : { sessions: [] }
        socket.send(JSON.stringify({ jsonrpc: '2.0', id, result }))
      })
      socket.send(JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true, replay_epoch: snapshot.replay_epoch } } }))
    })
    await page.goto(`/#/p/default/t/${snapshot.session_id}`)
    const paragraphs = page.getByTestId('assistant-text').locator('p')
    const draft = page.getByPlaceholder('Message Hermes')
    await expect(paragraphs.last()).toHaveText('Edit Sidebar/ThreadView now.')
    await draft.fill('Unsent draft')
    await dragFromStart(page, paragraphs.last(), draft)
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Edit Sidebar/ThreadView now.')
    await page.screenshot({ path: testInfo.outputPath('selection.png') })
    await page.mouse.click(2, 2)
    await dragFromStart(page, paragraphs.first(), draft)
    await page.keyboard.press('ControlOrMeta+c')
    await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).split(/\s+/).join(' ').trim())).toBe('First reply. And next? Edit Sidebar/ThreadView now.')
    await draft.focus()
    await draft.press('ControlOrMeta+a')
    await draft.press('ControlOrMeta+c')
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Unsent draft')
  })
}
