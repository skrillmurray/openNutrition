// A scale's weigh-in (Home Assistant, a Shortcut): a token that can only add weigh-ins, made in
// Settings, then the weigh-in arrives and shows in Stats as the scale's.
import { expect, test } from '@playwright/test'

test('a token for weigh-ins, and a weigh-in from the scale in Stats', async ({ page, playwright, baseURL }) => {
  const r = await page.request.post('/api/v1/auth/register', { data: { email: `scale-${Date.now()}@example.test`, password: 'correct horse battery staple', displayName: 'Sam' } })
  expect(r.status()).toBe(201)
  await page.request.patch('/api/v1/me', { data: { settings: { onboarded: true } } })
  await page.goto('/settings/data')
  await page.getByRole('button', { name: 'Create token' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Name').fill('Home Assistant')
  await sheet.getByRole('switch', { name: 'Daily totals' }).click()
  await sheet.getByRole('switch', { name: 'Add weigh-ins' }).click()
  await sheet.getByRole('button', { name: 'Create token' }).click()
  const token = (await sheet.locator('code').innerText()).trim()
  expect(token).toMatch(/^on_/)

  // Home Assistant has no session, only the token
  const ha = await playwright.request.newContext({ baseURL })
  const today = new Date().toISOString().slice(0, 10)
  const sent = await ha.post('/api/v1/integration/weigh-in', { headers: { authorization: `Bearer ${token}` }, data: { weight: '82.4', unit: 'kg', bodyFat: '18.4', date: today } })
  expect(sent.status()).toBe(200)
  expect(await sent.json()).toMatchObject({ weight: 'saved', weightKg: 82.4, bodyFat: 18.4 })
  expect((await ha.get(`/api/v1/body-weights?from=${today}&to=${today}`, { headers: { authorization: `Bearer ${token}` } })).status()).toBe(403)
  await ha.dispose()

  await page.keyboard.press('Escape')
  await page.goto('/settings/data')
  await expect(page.locator('.lrow', { hasText: 'Home Assistant' })).toContainText('Add weigh-ins')

  await page.goto('/stats')
  await page.getByRole('button', { name: /All weigh-ins/ }).click()
  await expect(page.getByRole('dialog').locator('.lrow', { hasText: '82.4' })).toContainText('scale')
})
