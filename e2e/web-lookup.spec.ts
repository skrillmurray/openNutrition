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

test('change the numbers of a meal found on the web, per serving', async ({ page }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `web-edit-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Tweaker' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  const item = {
    name: 'Chicken Teriyaki', brand: 'Fuel Meals', size: null, servingLabel: '1 tray', servingGrams: null,
    nutrients: { energy: 560, protein: 56, carbohydrate: 63, fat: 9 },
    sourceUrl: 'https://foods.fatsecret.com/calories-nutrition/fuel-meals/chicken-teriyaki', domain: 'foods.fatsecret.com', official: false, foundAt: '2026-12-28',
  }
  const saved = await page.request.post('/api/v1/foods/web-lookup/save', { data: { item } })
  expect(saved.status()).toBe(201)
  const id = (await saved.json()).food.id
  await page.goto(`/contribute?edit=${id}`)
  // the tray's numbers, not per 100 g, and no weight asked for
  await expect(page.getByLabel(/^Energy/)).toHaveValue('560')
  await expect(page.getByText(/weight of one serving is not known/)).toBeVisible()
  await page.getByLabel(/^Protein/).fill('52')
  await page.getByRole('button', { name: 'Save product' }).click()
  await expect.poll(async () => (await (await page.request.get(`/api/v1/foods/${id}`)).json()).food).toMatchObject({
    basisUnit: 'serving',
    nutrients: { energy: 560, protein: 52 },
    attribution: 'Found at foods.fatsecret.com on 2026-12-28, then changed by hand',
  })
})
