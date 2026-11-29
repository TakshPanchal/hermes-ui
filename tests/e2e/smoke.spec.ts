import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'

const healthUrl = 'http://127.0.0.1:5180/api/health'

async function waitForReady(): Promise<boolean> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(healthUrl)
      if (response.ok && (await response.json() as { state?: string }).state === 'ready') return true
    } catch {
      // The web server is still starting.
    }
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 500)
    await promise
  }
  return false
}

async function capture(page: Page, directory: string | undefined, name: string): Promise<void> {
  if (!directory) return
  await waitForStoredHydration(page)
  await expect(page.getByRole('button', { name: /^Model:/ })).toBeVisible()
  await mkdir(directory, { recursive: true })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.screenshot({ path: join(directory, `${name}-${colorScheme}.png`), fullPage: true })
  }
}

async function waitForStoredHydration(page: Page): Promise<void> {
  await expect(page.locator('aside[data-hydrated="true"]')).toBeVisible()
}

function escapeCssString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ')
}

function sessionRow(page: Page, sessionId: string): Locator {
  return page.locator(`[data-testid="thread-row"][data-session-id="${escapeCssString(sessionId)}"]`)
}

async function clickDeleteMenuItem(page: Page): Promise<void> {
  const item = page.getByRole('menuitem', { name: 'Delete' })
  await expect(item).toBeVisible()
  let previous: { x: number; y: number; width: number; height: number } | null = null
  for (let attempt = 0; attempt < 20; attempt++) {
    const box = await item.boundingBox()
    if (box !== null && box.width > 0 && box.height > 0 && previous !== null &&
      box.x === previous.x && box.y === previous.y && box.width === previous.width && box.height === previous.height) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      return
    }
    previous = box
    await page.waitForTimeout(50)
  }
  throw new Error('Delete menu item did not acquire a stable pointer target')
}

async function deleteSmokeSession(page: Page, sessionId: string): Promise<void> {
  await page.goto('/')
  await waitForStoredHydration(page)
  const row = sessionRow(page, sessionId)
  if (await row.count() === 0) return

  await row.getByRole('button').first().click()
  const composer = page.getByTestId('composer-input')
  await expect(composer).toBeVisible()
  const approval = page.getByRole('group', { name: 'Approval required' })
  const approvalVisible = await approval.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false)
  if (approvalVisible) {
    await approval.getByRole('button', { name: /Deny/ }).click()
    await expect(approval).toHaveCount(0)
  } else await composer.press('Escape')

  await expect(row.getByTitle(/delete thread|stop the turn first/i)).toBeEnabled({ timeout: 60_000 })
  await row.getByRole('button', { name: 'Thread actions' }).click()
  await clickDeleteMenuItem(page)
  await page.waitForTimeout(5_500)
  await page.reload()
  await waitForStoredHydration(page)
  if (await sessionRow(page, sessionId).count() > 0) throw new Error(`Leftover smoke session: ${sessionId}`)
}

function modelOption(value: string): RegExp {
  const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const slash = value.indexOf('/')
  const model = slash < 0 ? value : value.slice(slash + 1)
  return new RegExp(`${escape(model)}$`, 'i')
}

test.describe('Hermes UI smoke', () => {
  let cleanupSessionId: string | null = null
  let createSubmitted = false
  let consoleOutput: string[] = []

  test.beforeEach(async ({}, testInfo) => {
    cleanupSessionId = null
    createSubmitted = false
    consoleOutput = []
    testInfo.skip(!(await waitForReady()), 'Hermes gateway is not ready')
  })

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      const toastText = await page.getByRole('region').allTextContents().catch(() => [])
      await testInfo.attach('toast.txt', { body: toastText.join('\n'), contentType: 'text/plain' })
      await testInfo.attach('console.txt', { body: consoleOutput.join('\n'), contentType: 'text/plain' })
    }
    if (createSubmitted && cleanupSessionId === null) throw new Error('session.create was submitted but its response id was not captured; refusing unsafe cleanup')
    if (cleanupSessionId !== null) await deleteSmokeSession(page, cleanupSessionId)
  })

  test('creates, streams, approves, renames, and deletes a thread', async ({ page }) => {
    test.setTimeout(180_000)
    const suffix = Math.random().toString(36).slice(2)
    const title = `hermes-ui smoke ${suffix}`
    const model = process.env.HERMES_UI_SMOKE_MODEL
    const screenshotsDir = process.env.HERMES_UI_SMOKE_SCREENSHOTS
    let createRequestId: number | null = null
    let createSocket: unknown = null

    page.on('websocket', socket => {
      socket.on('framesent', frame => {
        try {
          const request = JSON.parse(frame.payload.toString()) as { id?: number; method?: string }
          if (createRequestId === null && request.method === 'session.create' && typeof request.id === 'number') {
            createRequestId = request.id
            createSocket = socket
          }
        } catch {
          // Ignore non-JSON frames.
        }
      })
      socket.on('framereceived', frame => {
        try {
          const response = JSON.parse(frame.payload.toString()) as { id?: number; result?: { session_id?: string } }
          if (cleanupSessionId === null && socket === createSocket && response.id === createRequestId &&
            typeof response.result?.session_id === 'string') cleanupSessionId = response.result.session_id
        } catch {
          // Ignore non-JSON frames.
        }
      })
    })
    page.on('console', message => {
      const location = message.location()
      consoleOutput.push(`${message.type()} ${location.url}:${location.lineNumber}`)
    })

    await page.goto('/')
    await waitForStoredHydration(page)
    await page.getByRole('button', { name: 'New thread', exact: true }).click()
    await expect(page.getByTestId('composer-input')).toBeVisible()
    await capture(page, screenshotsDir, 'new-thread')

    if (model) {
      await page.getByRole('button', { name: /^Model:/ }).click()
      await page.getByRole('option', { name: modelOption(model) }).click()
    }

    const composer = page.getByTestId('composer-input')
    await composer.fill('Reply with exactly: pong')
    createSubmitted = true
    await composer.press('Enter')
    await expect.poll(() => cleanupSessionId).not.toBeNull()
    await expect(page.getByRole('heading', { name: 'Where should we work?' })).toHaveCount(0, { timeout: 10_000 })
    await expect(page.getByTestId('assistant-text').filter({ hasText: 'pong' }).last()).toBeVisible({ timeout: 60_000 })

    // A reload returns to the same thread and rebuilds it from stored history.
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible({ timeout: 60_000 })
    await page.reload()
    await waitForStoredHydration(page)
    await expect(page.getByTestId('user-message').filter({ hasText: 'Reply with exactly: pong' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('assistant-text').filter({ hasText: 'pong' }).last()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 60_000 })

    await composer.fill(`Use the terminal tool to run: rm -rf /tmp/hermes-ui-smoke-${suffix}`)
    await composer.press('Enter')
    const approval = page.getByRole('group', { name: 'Approval required' })
    await expect(approval).toBeVisible({ timeout: 60_000 })
    await capture(page, screenshotsDir, 'approval-card')
    if (process.env.HERMES_UI_SMOKE_EXERCISE_CLEANUP === '1') throw new Error('Intentional fallback cleanup exercise')
    await page.keyboard.press('O')
    await expect(page.getByTestId('tool-row').filter({ hasText: `rm -rf /tmp/hermes-ui-smoke-${suffix}` }).last()).toBeVisible({ timeout: 60_000 })
    await capture(page, screenshotsDir, 'transcript-tool-row')

    const row = sessionRow(page, cleanupSessionId!)
    await row.getByRole('button').first().focus()
    await page.keyboard.press('F2')
    await row.getByRole('textbox').fill(title)
    await page.keyboard.press('Enter')
    await expect(row.getByText(title, { exact: true })).toBeVisible()
    await capture(page, screenshotsDir, 'sidebar-rows')
    await row.hover()
    await capture(page, screenshotsDir, 'sidebar-row-hover')

    await page.keyboard.press('ControlOrMeta+k')
    await expect(page.getByRole('dialog')).toBeVisible()
    await capture(page, screenshotsDir, 'command-palette')
    await page.keyboard.press('Escape')

    const currentRow = sessionRow(page, cleanupSessionId!)
    await expect(currentRow.getByTitle(/delete thread|stop the turn first/i)).toBeEnabled({ timeout: 60_000 })
    await currentRow.getByRole('button', { name: 'Thread actions' }).click()
    await clickDeleteMenuItem(page)
    await page.waitForTimeout(5_500)
    await page.reload()
    await waitForStoredHydration(page)
    await expect(sessionRow(page, cleanupSessionId!)).toHaveCount(0)
  })
})