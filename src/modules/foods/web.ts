// A menu item picked in "Find on the web" becomes the person's own food: the same kind of record as
// one typed in by hand (so it can be edited, deleted and reviewed), with the page it came from.
import { z } from 'zod'
import type { Db } from '@/db'
import { foods } from '@/db/schema'
import type { Food } from './service'
import { energyLooksInconsistent } from '@/lib/nutrients/calc'
import { cleanNutrients, completeness } from '@/lib/nutrients/registry'
import { WEB_NUTRIENTS, type CheckedItem } from '@/lib/webNutrition'
import type { User } from '@/server/session'
import { LICENSES } from '../sources/licenses'
import { searchKey } from './text'

const value = z.number().min(0).max(100000)
export const checkedItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(120).nullable(),
  size: z.string().trim().max(80).nullable(),
  servingLabel: z.string().trim().min(1).max(80),
  servingGrams: z.number().positive().max(5000).nullable(),
  nutrients: z.object(Object.fromEntries(WEB_NUTRIENTS.map((k) => [k, value.optional()])) as Record<(typeof WEB_NUTRIENTS)[number], z.ZodOptional<typeof value>>).refine((n) => n.energy !== undefined, 'energy is required'),
  sourceUrl: z.string().url().max(2000).refine((u) => /^https?:\/\//.test(u), 'http(s) only'),
  domain: z.string().max(253),
  official: z.boolean(),
  foundAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})

export async function saveWebFood(db: Db, user: User, item: CheckedItem): Promise<Food> {
  const perServing = cleanNutrients(item.nutrients)
  const grams = item.servingGrams
  const nutrients = grams ? cleanNutrients(Object.fromEntries(Object.entries(perServing).map(([k, v]) => [k, Math.round((v * 100) / grams * 10) / 10]))) : perServing
  const name = item.size && !item.name.toLowerCase().includes(item.size.toLowerCase()) ? `${item.name}, ${item.size}` : item.name
  const servings = grams ? [{ id: 's1', label: item.servingLabel, quantity: grams, unit: 'g' as const }] : [{ id: 's1', label: item.servingLabel, quantity: 1, unit: 'serving' as const }]
  const [row] = await db
    .insert(foods)
    .values({
      source: 'user',
      sourceId: crypto.randomUUID(),
      name,
      brand: item.brand,
      basisUnit: grams ? 'g' : 'serving',
      nutrients,
      nutrientFlags: {},
      servings,
      defaultServingId: 's1',
      license: LICENSES.user.id,
      attribution: `As published at ${item.domain} on ${item.foundAt}`,
      sourceUrl: item.sourceUrl,
      completeness: completeness(nutrients),
      qualityFlags: ['web_lookup', ...(energyLooksInconsistent(nutrients) ? ['energy_inconsistent'] : [])],
      status: user.role === 'admin' ? 'active' : 'pending',
      createdBy: user.id,
      searchText: searchKey(name, item.brand),
    })
    .returning()
  return row
}
