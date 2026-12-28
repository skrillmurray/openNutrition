// Numbers an AI read off a web page are only kept when they are really on that page. Pure: no I/O.

export const WEB_NUTRIENTS = ['energy', 'protein', 'carbohydrate', 'fat', 'saturated_fat', 'sugars', 'fibre', 'sodium'] as const
export type WebNutrient = (typeof WEB_NUTRIENTS)[number]

export interface WebItem {
  name: string
  brand: string | null
  size: string | null
  servingLabel: string
  servingGrams: number | null
  nutrients: Partial<Record<WebNutrient, number>>
  /** index into the pages the model was given */
  page: number
}

export interface WebPage {
  url: string
  text: string
}

export interface CheckedItem {
  name: string
  brand: string | null
  size: string | null
  servingLabel: string
  servingGrams: number | null
  nutrients: Partial<Record<WebNutrient, number>>
  sourceUrl: string
  domain: string
  /** the page is on the chain's own site */
  official: boolean
  /** YYYY-MM-DD */
  foundAt: string
}

export interface WebGroup {
  key: string
  name: string
  brand: string | null
  size: string | null
  /** official first, then in the order found; one per domain */
  options: CheckedItem[]
  /** energy differs by more than 10% between options */
  disagree: boolean
}

// A plain space never groups digits: table cells side by side ("720 360") are two numbers.
const GROUPED = /\d{1,3}(?:[,.'  ]\d{3})+(?:[.,]\d+)?/g
const PLAIN = /\d+(?:[.,]\d+)?/g

/** Every number in a text, read the ways a nutrition page writes them (1,250 · 1.250 · 2.5 · 2,5). */
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>()
  for (const m of text.matchAll(GROUPED)) {
    const raw = m[0]
    const lastSep = Math.max(raw.lastIndexOf('.'), raw.lastIndexOf(','))
    const tail = raw.slice(lastSep + 1)
    // 1,250 or 1.250: a thousands group; 1,250.5: thousands plus decimals
    out.add(Number(tail.length === 3 ? raw.replace(/[,.'  ]/g, '') : `${raw.slice(0, lastSep).replace(/[,.'  ]/g, '')}.${tail}`))
  }
  for (const m of text.matchAll(PLAIN)) out.add(Number(m[0].replace(',', '.')))
  out.delete(NaN)
  return out
}

const near = (found: Set<number>, v: number) => found.has(v) || found.has(Math.round(v)) || found.has(Math.round(v * 10) / 10)

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

const squash = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '')

/** Is this page on the chain's own site? Its domain's first label is one query word, or two or three
 *  in a row ("fuel meals" -> fuelmeals.com). It must match whole, so hardfuelmeals.com is not it. */
export function isOfficial(url: string, query: string): boolean {
  const label = squash(domainOf(url).split('.')[0] ?? '')
  if (label.length < 3) return false
  const words = query.split(/\s+/).map(squash).filter(Boolean)
  for (let i = 0; i < words.length; i++)
    for (let n = 1; n <= 3 && i + n <= words.length; n++) if (words.slice(i, i + n).join('') === label) return true
  return false
}

const firstWord = (s: string | null) => (s ?? '').trim().split(/\s+/)[0] ?? ''
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The name without the brand in front ("Subway Footlong Italian B.M.T." -> "Footlong Italian B.M.T."). */
function cleanName(name: string, brand: string | null): string {
  let n = name.trim()
  for (const b of [brand?.trim(), firstWord(brand)].filter((x): x is string => !!x && x.length >= 2)) {
    const re = new RegExp(`^(${escape(b)}(['’]s)?[\\s:,\\-–]+)+`, 'i')
    if (re.test(n) && n.replace(re, '').trim()) n = n.replace(re, '').trim()
  }
  return n
}

/** "Italian B.M.T., Footlong": the size added only when the name does not say it already. */
export function nameWithSize(i: { name: string; size: string | null }): string {
  return i.size && !i.name.toLowerCase().includes(i.size.toLowerCase()) ? `${i.name}, ${i.size}` : i.name
}

/** "Subway Italian B.M.T., Footlong" */
export function itemTitle(i: { brand: string | null; name: string; size: string | null }): string {
  return [i.brand, nameWithSize(i)].filter(Boolean).join(' ')
}

const VAGUE_SERVING = /^(serving( size)?|portion|1 serving|amount per serving|per serving)?$/i

export function verifyItem(item: WebItem, pages: WebPage[], query: string, now = new Date()): CheckedItem | null {
  const page = pages[item.page]
  if (!page) return null
  const found = numbersIn(page.text)
  const nutrients: Partial<Record<WebNutrient, number>> = {}
  for (const k of WEB_NUTRIENTS) {
    const v = item.nutrients[k]
    if (typeof v === 'number' && v >= 0 && near(found, v)) nutrients[k] = v
  }
  if (nutrients.energy === undefined) return null
  // a weight the page states, and one that can be right (no food has more than 900 kcal in 100 g)
  const g = item.servingGrams
  const grams = g !== null && g >= 10 && (nutrients.energy * 100) / g <= 900 && near(found, g) ? g : null
  const brand = item.brand?.trim() || null
  const size = item.size?.trim() || null
  const label = item.servingLabel.trim()
  return {
    name: cleanName(item.name, brand),
    brand,
    size,
    servingLabel: VAGUE_SERVING.test(label) ? (size ? `1 ${size.toLowerCase()}` : '1 serving') : label,
    servingGrams: grams,
    nutrients,
    sourceUrl: page.url,
    domain: domainOf(page.url),
    official: isOfficial(page.url, query),
    foundAt: now.toISOString().slice(0, 10),
  }
}

// The same item however a page writes it: brand by its first word, the name without brand or size.
function keyOf(i: CheckedItem): string {
  const brand = squash(firstWord(i.brand))
  const size = squash(i.size ?? '')
  let name = squash(i.name)
  if (brand && name.startsWith(brand) && name.length > brand.length) name = name.slice(brand.length)
  if (size) name = name.split(size).join('')
  return `${brand}|${name}|${size}`
}

export function groupItems(items: CheckedItem[]): WebGroup[] {
  const groups = new Map<string, WebGroup>()
  for (const i of items) {
    const key = keyOf(i)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { key, name: i.name, brand: i.brand, size: i.size, options: [], disagree: false }))
    if (g.options.some((o) => o.domain === i.domain)) continue
    g.options.push(i)
  }
  for (const g of groups.values()) {
    g.options.sort((a, b) => Number(b.official) - Number(a.official))
    const e = g.options.map((o) => o.nutrients.energy!)
    g.disagree = e.length > 1 && Math.max(...e) > Math.min(...e) * 1.1
  }
  return [...groups.values()]
}
