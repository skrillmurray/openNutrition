import { describe, expect, it } from 'vitest'
import { domainOf, groupItems, isOfficial, itemTitle, numbersIn, verifyItem, type CheckedItem, type WebItem } from '@/lib/webNutrition'

const page = {
  url: 'https://fastfoodnutrition.org/subway/italian-bmt/footlong',
  text: 'A Subway Footlong Italian B.M.T. contains 720 calories, 32 grams of fat and 78 grams of carbohydrates. Protein 38g. Sodium 2,600 mg. Saturated Fat 12 g',
}
const item = (o: Partial<WebItem> = {}): WebItem => ({
  name: 'Italian B.M.T.', brand: 'Subway', size: 'Footlong', servingLabel: '1 footlong', servingGrams: null,
  nutrients: { energy: 720, fat: 32, carbohydrate: 78, protein: 38, sodium: 2600, saturated_fat: 12 }, page: 0, ...o,
})

describe('numbersIn', () => {
  it('reads plain, unit-glued, thousands and decimal-comma numbers', () => {
    const n = numbersIn('720 kcal, 32g fat, 1,250 cal, 2.5 g, 3,5 g, 2,600mg')
    for (const v of [720, 32, 1250, 2.5, 3.5, 2600]) expect(n.has(v)).toBe(true)
  })
  it('never merges table cells that sit side by side', () => {
    const n = numbersIn('Calories 720 360')
    expect(n.has(720)).toBe(true)
    expect(n.has(360)).toBe(true)
    expect(n.has(720360)).toBe(false)
  })
})

describe('verifyItem', () => {
  it('keeps numbers that are on the page', () => {
    const c = verifyItem(item(), [page], 'subway footlong italian bmt', new Date('2026-12-27T12:00:00Z'))!
    expect(c.nutrients).toEqual({ energy: 720, fat: 32, carbohydrate: 78, protein: 38, sodium: 2600, saturated_fat: 12 })
    expect(c.sourceUrl).toBe(page.url)
    expect(c.domain).toBe('fastfoodnutrition.org')
    expect(c.official).toBe(false)
    expect(c.foundAt).toBe('2026-12-27')
  })
  it('drops a nutrient the page does not state', () => {
    const c = verifyItem(item({ nutrients: { energy: 720, fibre: 9 } }), [page], 'subway')!
    expect(c.nutrients).toEqual({ energy: 720 })
  })
  it('drops the whole item when its energy is not on the page', () => {
    expect(verifyItem(item({ nutrients: { energy: 1250, fat: 32 } }), [page], 'subway')).toBeNull()
  })
  it('drops an item that cites a page that does not exist', () => {
    expect(verifyItem(item({ page: 3 }), [page], 'subway')).toBeNull()
  })
})

describe('domains', () => {
  it('strips www and spots the chain site', () => {
    expect(domainOf('https://www.subway.com/en-us/x')).toBe('subway.com')
    expect(isOfficial('https://www.subway.com/en-us/x', 'Subway footlong italian bmt')).toBe(true)
    expect(isOfficial('https://fastfoodnutrition.org/subway/x', 'subway footlong')).toBe(false)
    expect(isOfficial('https://www.mcdonalds.com/us/x', "McDonald's big mac")).toBe(true)
  })
  it('joins a brand written as two or three words, but not a longer lookalike', () => {
    expect(isOfficial('https://www.fuelmeals.com/products/x', 'fuel meals chicken teriyaki')).toBe(true)
    expect(isOfficial('https://www.tacobell.com/food/x', 'taco bell crunchwrap')).toBe(true)
    expect(isOfficial('https://hardfuelmeals.com/product/x', 'fuel meals breakfast burrito')).toBe(false)
    expect(isOfficial('https://fuelmealsvn.com/product/x', 'fuel meals chicken teriyaki')).toBe(false)
  })
})

describe('groupItems', () => {
  const c = (o: Partial<CheckedItem>): CheckedItem => ({
    name: 'Italian B.M.T.', brand: 'Subway', size: 'Footlong', servingLabel: '1 footlong', servingGrams: null,
    nutrients: { energy: 720 }, sourceUrl: 'https://a.example/x', domain: 'a.example', official: false, foundAt: '2026-12-27', ...o,
  })
  it('groups by name and size, official first, and flags disagreement over 10%', () => {
    const g = groupItems([
      c({}),
      c({ nutrients: { energy: 1250 }, sourceUrl: 'https://b.example/y', domain: 'b.example' }),
      c({ official: true, domain: 'subway.com', sourceUrl: 'https://subway.com/z', nutrients: { energy: 730 } }),
      c({ size: '6 inch', nutrients: { energy: 360 } }),
    ])
    expect(g).toHaveLength(2)
    expect(g[0].size).toBe('Footlong')
    expect(g[0].options[0].official).toBe(true)
    expect(g[0].disagree).toBe(true)
    expect(g[1].disagree).toBe(false)
  })
  it('keeps one option per source domain', () => {
    expect(groupItems([c({}), c({})])[0].options).toHaveLength(1)
  })
})

describe('what the model writes, tidied (seen with a real local model)', () => {
  const pg = { url: 'https://fastfoodnutrition.org/x', text: 'Footlong Italian B.M.T. 720 calories. Serving Size 426 g. 1 Bowl 580 calories' }
  it('does not repeat the brand or the size in the title', () => {
    const c = verifyItem(item({ name: 'Subway Footlong Italian B.M.T.', brand: 'Subway', nutrients: { energy: 720 } }), [pg], 'subway')!
    expect(c.name).toBe('Footlong Italian B.M.T.')
    expect(itemTitle(c)).toBe('Subway Footlong Italian B.M.T.')
    expect(itemTitle({ brand: 'Subway', name: 'Italian B.M.T.', size: 'Footlong' })).toBe('Subway Italian B.M.T., Footlong')
  })
  it('replaces a serving label that says nothing', () => {
    expect(verifyItem(item({ servingLabel: 'Serving Size', nutrients: { energy: 720 } }), [pg], 'subway')!.servingLabel).toBe('1 footlong')
    expect(verifyItem(item({ size: null, servingLabel: 'Serving Size', nutrients: { energy: 720 } }), [pg], 'subway')!.servingLabel).toBe('1 serving')
  })
  it('drops a serving weight that cannot be right', () => {
    expect(verifyItem(item({ servingGrams: 1, nutrients: { energy: 580 } }), [pg], 'chipotle')!.servingGrams).toBeNull()
    expect(verifyItem(item({ servingGrams: 426, nutrients: { energy: 720 } }), [pg], 'subway')!.servingGrams).toBe(426)
  })
  it('puts the same item in one group however the brand and size are written', () => {
    const base = { servingLabel: '1 bowl', servingGrams: null, official: false, foundAt: '2026-12-27' }
    const g = groupItems([
      { ...base, name: 'Chicken Burrito Bowl', brand: 'Chipotle', size: null, nutrients: { energy: 580 }, sourceUrl: 'https://a.example/', domain: 'a.example' },
      { ...base, name: 'Chipotle Chicken Burrito Bowl', brand: 'Chipotle Mexican Grill', size: null, nutrients: { energy: 855 }, sourceUrl: 'https://b.example/', domain: 'b.example' },
      { ...base, name: 'Footlong Italian B.M.T.', brand: 'Subway', size: 'Footlong', nutrients: { energy: 720 }, sourceUrl: 'https://a.example/', domain: 'a.example' },
      { ...base, name: 'Italian B.M.T.', brand: 'Subway', size: 'Footlong', nutrients: { energy: 730 }, sourceUrl: 'https://b.example/', domain: 'b.example' },
    ])
    expect(g).toHaveLength(2)
    expect(g[0].disagree).toBe(true)
    expect(g[1].options).toHaveLength(2)
  })
})
