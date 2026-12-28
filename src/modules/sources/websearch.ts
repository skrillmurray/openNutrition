// The search engine behind "Find on the web": a SearXNG instance the admin runs (WEB_SEARCH_URL).
// Only its JSON API is used, so its settings.yml must list json under search.formats.
import { config } from '@/server/config'
import { fetchJson } from './http'
import { ProviderError } from './types'

export interface WebResult {
  url: string
  title: string
  snippet: string
}

interface SearxResult {
  url?: unknown
  title?: unknown
  content?: unknown
}

export async function searchWeb(query: string, opts: { language?: string; signal?: AbortSignal } = {}): Promise<WebResult[]> {
  const base = config().WEB_SEARCH_URL
  if (!base) throw new ProviderError('searxng', 'not_configured', 'No search engine is set up on this server')
  const u = new URL('search', base.endsWith('/') ? base : `${base}/`)
  u.searchParams.set('q', `${query} nutrition`)
  u.searchParams.set('format', 'json')
  if (opts.language) u.searchParams.set('language', opts.language)
  const { data } = await fetchJson('searxng', u.toString(), { timeoutMs: 10_000, signal: opts.signal, headers: { accept: 'application/json' } })
  const results = (data as { results?: SearxResult[] } | null)?.results
  if (!Array.isArray(results)) throw new ProviderError('searxng', 'invalid_response', 'The search engine sent no results list (is format json allowed?)')
  return results
    .filter((r): r is { url: string; title?: unknown; content?: unknown } => typeof r.url === 'string' && /^https?:\/\//.test(r.url))
    .map((r) => ({ url: r.url, title: typeof r.title === 'string' ? r.title : '', snippet: typeof r.content === 'string' ? r.content : '' }))
}
