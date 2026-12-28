// A recipe someone shares from another app arrives as a short message with a link in it
// ("Check out this recipe ... https://..."), sometimes as the whole mailto: link. Recipe readers such
// as JustTheRecipe wrap the original page in their own link (?url=...); their pages are built in the
// browser and hold no recipe, so the original page is the one to read.

const WRAPPERS = new Set(['justtherecipe.com'])
const URLS = /https?:\/\/[^\s<>"'`]+/gi

/** The page a recipe reader's link shows, or the link itself. */
export function unwrapRecipeLink(link: string): string {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return link
  }
  if (!WRAPPERS.has(url.hostname.replace(/^www\./, ''))) return link
  // everything after url= is the page, its own ? and & included (they are often not encoded)
  const m = url.search.match(/[?&]url=(.+)$/)
  if (!m) return link
  let inner = m[1]
  if (/^https?%3A/i.test(inner)) {
    try {
      inner = decodeURIComponent(inner)
    } catch {
      return link
    }
  }
  return /^https?:\/\//i.test(inner) ? inner : link
}

/**
 * The recipe link in something shared or pasted, when that is what it is: a link, or a few lines
 * of message around one. An ingredient list that happens to hold a link is left alone (null).
 */
export function sharedRecipeLink(input: string): string | null {
  let text = input.trim()
  if (/^mailto:/i.test(text)) {
    const q = new URLSearchParams(text.slice(text.indexOf('?') + 1))
    text = [q.get('subject'), q.get('body')].filter(Boolean).join('\n')
  }
  const links = (text.match(URLS) ?? []).map((l) => l.replace(/[.,;:!?)\]]+$/, ''))
  if (!links.length) return null
  const rest = text.replace(URLS, '').split('\n').map((l) => l.trim()).filter((l) => /\p{L}|\p{N}/u.test(l))
  return rest.length <= 2 ? unwrapRecipeLink(links[0]) : null
}
