import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { excerpt, researchMeal } from '@/modules/ai/research'
import { htmlToText } from '@/modules/sources/webpage'
import { ProviderError } from '@/modules/sources/types'
import { eq } from 'drizzle-orm'
import { users } from '@/db/schema'
import { resetConfig } from '@/server/config'
import { POST as lookup } from '@/app/api/v1/foods/web-lookup/route'
import { POST as save } from '@/app/api/v1/foods/web-lookup/save/route'
import { GET as sources } from '@/app/api/v1/sources/route'
import { GET as getFoodRoute, PUT as putFood } from '@/app/api/v1/foods/[id]/route'


const page = { url: 'https://fastfoodnutrition.org/subway/italian-bmt/footlong', text: htmlToText(readFileSync(new URL('../fixtures/web/fastfood-bmt.html', import.meta.url), 'utf8')) }
const results = [
  { url: 'https://www.subway.com/en-us/menunutrition/x', title: 'Subway', snippet: '' },
  { url: page.url, title: 'Fast Food Nutrition', snippet: '720 calories' },
]

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
const before = process.env.AI_PROVIDER
const getUser = async (db: typeof h.db, id: string) => (await db.select().from(users).where(eq(users.id, id)))[0]
beforeAll(async () => {
  process.env.AI_PROVIDER = 'mock'
  resetConfig()
  h = await freshDb()
  alice = await signUp('alice')
})
afterAll(async () => {
  if (before === undefined) delete process.env.AI_PROVIDER
  else process.env.AI_PROVIDER = before
  resetConfig()
  await h.close()
})

describe('researchMeal', () => {
  it('reads the pages that answer and keeps only numbers that are on them', async () => {
    const user = await getUser(h.db, alice.id)
    const fetched: string[] = []
    const r = await researchMeal(h.db, user, 'subway footlong italian bmt', {
      search: async () => results,
      // the chain's site is blocked, as subway.com is in real life
      fetchPage: async (u) => (fetched.push(u), u === page.url ? page : null),
      now: new Date('2026-12-27T12:00:00Z'),
    })
    expect(fetched[0]).toBe(results[0].url)
    expect(r.groups).toHaveLength(1)
    expect(r.groups[0].options).toHaveLength(1)
    expect(r.groups[0].options[0]).toMatchObject({ domain: 'fastfoodnutrition.org', official: false, nutrients: { energy: 720, protein: 38, carbohydrate: 78, fat: 32, saturated_fat: 12, sodium: 2600 } })
  })
  it('leaves room for other sites when the official one has many pages', async () => {
    const own = [1, 2, 3, 4, 5].map((i) => ({ url: `https://www.subway.com/blog/${i}`, title: 'Subway', snippet: '' }))
    const fetched: string[] = []
    await researchMeal(h.db, await getUser(h.db, alice.id), 'subway footlong', {
      search: async () => [...own, { url: page.url, title: 'Fast Food Nutrition', snippet: '' }],
      fetchPage: async (u) => (fetched.push(u), u === page.url ? page : null),
    })
    expect(fetched.filter((u) => u.includes('subway.com'))).toHaveLength(2)
    expect(fetched).toContain(page.url)
  })

  it('finds nothing when no page answers', async () => {
    const user = await getUser(h.db, alice.id)
    const r = await researchMeal(h.db, user, 'subway footlong', { search: async () => results, fetchPage: async () => null })
    expect(r.groups).toEqual([])
  })
  it('turns a search engine failure into search_unavailable', async () => {
    const user = await getUser(h.db, alice.id)
    await expect(researchMeal(h.db, user, 'subway', { search: async () => { throw new ProviderError('searxng', 'network', 'down') } })).rejects.toMatchObject({ status: 503, code: 'search_unavailable' })
  })
})

describe('excerpt', () => {
  it('keeps the parts around nutrition words and stays under the limit', () => {
    const text = `${'lorem ipsum '.repeat(2000)}\nCalories 720\nProtein 38g\n${'dolor sit '.repeat(2000)}`
    const e = excerpt(text, 600)
    expect(e.length).toBeLessThanOrEqual(600)
    expect(e).toContain('Calories 720')
    expect(e).toContain('Protein 38g')
  })
})

const checked = {
  name: 'Italian B.M.T.', brand: 'Subway', size: 'Footlong', servingLabel: '1 footlong', servingGrams: null,
  nutrients: { energy: 720, protein: 38, carbohydrate: 78, fat: 32 }, sourceUrl: page.url, domain: 'fastfoodnutrition.org', official: false, foundAt: '2026-12-27',
}

describe('web lookup routes', () => {
  it('is off without a search engine', async () => {
    const r = await call(lookup, 'POST', '/x', { cookie: alice.cookie, body: { query: 'subway footlong' } })
    expect(r.status).toBe(503)
    expect(r.json.error.code).toBe('search_unavailable')
    const s = await call(sources as never, 'GET', '/x')
    expect(s.json.sources.find((x: { id: string }) => x.id === 'web').live).toBe(false)
  })
  it('saves a pick as your own food, per serving, with its source', async () => {
    const r = await call(save, 'POST', '/x', { cookie: alice.cookie, body: { item: checked } })
    expect(r.status).toBe(201)
    const f = r.json.food
    expect(f).toMatchObject({ name: 'Italian B.M.T., Footlong', brand: 'Subway', basisUnit: 'serving', sourceUrl: page.url })
    expect(f.nutrients.energy).toBe(720)
    expect(f.attribution).toBe('As published at fastfoodnutrition.org on 2026-12-27')
    const again = await call(getFoodRoute as never, 'GET', `/x`, { cookie: alice.cookie, params: { id: f.id } })
    expect(again.status).toBe(200)
  })
  it('stores per 100 g when the page states the weight', async () => {
    const r = await call(save, 'POST', '/x', { cookie: alice.cookie, body: { item: { ...checked, servingGrams: 480 } } })
    expect(r.json.food.basisUnit).toBe('g')
    expect(r.json.food.nutrients.energy).toBe(150)
    expect(r.json.food.servings[0]).toMatchObject({ label: '1 footlong', quantity: 480, unit: 'g' })
  })
  it('keeps the exact numbers when it stores per 100 g', async () => {
    const r = await call(save, 'POST', '/x', { cookie: alice.cookie, body: { item: { ...checked, servingGrams: 468, nutrients: { energy: 560, protein: 56, fat: 9 } } } })
    const per100 = r.json.food.nutrients
    expect((per100.energy * 468) / 100).toBeCloseTo(560, 6)
    expect((per100.fat * 468) / 100).toBeCloseTo(9, 6)
  })
  describe('editing a food found on the web', () => {
    const edit = (id: string, body: Record<string, unknown>) => call(putFood as never, 'PUT', '/x', { cookie: alice.cookie, params: { id }, body })
    it('stays per serving when no weight is known, and says the numbers were changed', async () => {
      const f = (await call(save, 'POST', '/x', { cookie: alice.cookie, body: { item: checked } })).json.food
      const r = await edit(f.id, { name: f.name, brand: f.brand, basisUnit: 'serving', nutrients: { energy: 700, protein: 40 }, servings: [{ label: '1 footlong', quantity: 1, unit: 'serving' }] })
      expect(r.status).toBe(200)
      expect(r.json.food).toMatchObject({ basisUnit: 'serving', sourceUrl: page.url, attribution: 'Found at fastfoodnutrition.org on 2026-12-27, then changed by hand' })
      expect(r.json.food.nutrients).toMatchObject({ energy: 700, protein: 40 })
      expect(r.json.food.servings[0]).toMatchObject({ label: '1 footlong', quantity: 1, unit: 'serving' })
      expect(r.json.food.qualityFlags).toContain('web_lookup')
    })
    it('moves to per 100 g once the weight is given', async () => {
      const f = (await call(save, 'POST', '/x', { cookie: alice.cookie, body: { item: checked } })).json.food
      const r = await edit(f.id, { name: f.name, basisUnit: 'g', nutrients: { energy: 150 }, servings: [{ label: '1 footlong', quantity: 480, unit: 'g' }] })
      expect(r.json.food).toMatchObject({ basisUnit: 'g' })
    })
    it('does not turn a food weighed per 100 g into one per serving', async () => {
      const id = (await call(save, 'POST', '/x', { cookie: alice.cookie, body: { item: { ...checked, servingGrams: 480 } } })).json.food.id
      const r = await edit(id, { name: 'x', basisUnit: 'serving', nutrients: { energy: 700 }, servings: [] })
      expect(r.status).toBe(400)
    })
  })
  it('refuses a source that is not a web page', async () => {
    const r = await call(save, 'POST', '/x', { cookie: alice.cookie, body: { item: { ...checked, sourceUrl: 'javascript:alert(1)' } } })
    expect(r.status).toBe(400)
  })
})
