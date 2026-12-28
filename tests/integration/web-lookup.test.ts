import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDb, signUp } from '../helpers'
import { excerpt, researchMeal } from '@/modules/ai/research'
import { htmlToText } from '@/modules/sources/webpage'
import { ProviderError } from '@/modules/sources/types'
import { eq } from 'drizzle-orm'
import { users } from '@/db/schema'
import { resetConfig } from '@/server/config'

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
