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
