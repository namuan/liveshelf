import { expect, test } from '@playwright/test'

test('boots the seeded library and switches between primary views', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
  await expect(page.getByText(/tracks · queries run against the SQLite materialized view/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Meta-schema' })).toBeVisible()

  await page.getByRole('button', { name: 'Meta-schema' }).click()
  await expect(page.getByRole('heading', { name: 'Meta-schema' })).toBeVisible()

  await page.getByRole('button', { name: 'Paper trail' }).click()
  await expect(page.getByRole('heading', { name: 'Paper trail' })).toBeVisible()
})

test('sync console reacts immediately to offline mode', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()

  const offlineToggle = page.locator('.switch input')
  await page.locator('.switch__track').click()
  await expect(offlineToggle).toBeChecked()

  await expect(page.locator('.switch__label')).toHaveText('Offline (airplane mode)')
  const syncConsole = page.locator('.console')
  await expect(syncConsole.getByRole('button', { name: 'Push' })).toBeDisabled()
  await expect(syncConsole.getByRole('button', { name: 'Pull' })).toBeDisabled()

  await page.locator('.switch__track').click()
  await expect(offlineToggle).not.toBeChecked()
  await expect(page.locator('.switch__label')).toHaveText('Online')
})

test('pulls updates automatically on startup without pushing local changes', async ({ page }) => {
  const syncRequests = []
  page.on('request', (request) => {
    if (request.url().includes('/api/sync/main/events')) syncRequests.push(request.method())
  })

  const automaticPull = page.waitForRequest((request) => (
    request.method() === 'GET' && request.url().includes('/api/sync/main/events?')
  ))

  await page.goto('/')
  await automaticPull
  await page.waitForTimeout(100)

  expect(syncRequests).toContain('GET')
  expect(syncRequests).not.toContain('POST')
})
