// Find a chain meal on the web and log it. The stub search engine (e2e/mock-web.mjs) returns one page;
// the mock AI reads two items off it, and the one whose numbers are not on the page is dropped.
import { expect, test } from '@playwright/test'

test('find a restaurant meal on the web and log it', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `web-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Hungry' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  await page.goto('/add?meal=lunch')
  await page.getByPlaceholder('Search foods and brands').fill('subway footlong italian bmt')
  await page.getByRole('button', { name: /Find "subway footlong italian bmt" on the web/ }).click()
  const sheet = page.getByRole('dialog')
  const group = sheet.getByRole('region', { name: 'Subway Italian B.M.T., Footlong' })
  // one option: the invented second answer (999 kcal) is not on the page
  await expect(group.getByRole('button')).toHaveCount(1)
  await expect(group.getByText('720 kcal · 38 g P · 78 g C · 32 g F')).toBeVisible()
  await expect(group.getByText(/Third-party site/)).toBeVisible()
  await page.screenshot({ path: 'e2e/.tmp/shots/web-lookup.png' })
  await group.getByRole('button').click()
  const amount = page.getByRole('dialog')
  await expect(amount).toContainText('Italian B.M.T., Footlong')
  await amount.getByRole('button', { name: /^Log/ }).click()
  await page.goto('/')
  await expect(page.locator('section[aria-label="Lunch"]').getByText('Italian B.M.T.', { exact: false }).first()).toBeVisible()
})
