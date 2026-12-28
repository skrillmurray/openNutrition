// Fetch a web page for "Find on the web" without letting a search result reach this server's own
// network: every address a host resolves to, also after a redirect, must be public. HTML becomes
// plain text, one table cell or list item per line, without scripts, styles or navigation.
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { WebPage } from '@/lib/webNutrition'
import { config } from '@/server/config'

const MAX_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 8000
const MAX_REDIRECTS = 3

function v4Private(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
}

export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) return !v4Private(ip)
  if (kind !== 6) return false
  const x = ip.toLowerCase()
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x)
  if (mapped) return !v4Private(mapped[1])
  if (x === '::' || x === '::1') return false
  return !/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x)
}

async function resolveAll(host: string): Promise<string[]> {
  return (await dnsLookup(host, { all: true })).map((a) => a.address)
}

async function allowed(url: URL, lookup: (h: string) => Promise<string[]>): Promise<boolean> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  if (config().WEB_LOOKUP_ALLOW_PRIVATE) return true
  const host = url.hostname.replace(/^\[|\]$/g, '')
  let ips: string[]
  try {
    ips = isIP(host) ? [host] : await lookup(host)
  } catch {
    return false
  }
  return ips.length > 0 && ips.every(isPublicAddress)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|header|footer|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(td|th)\b[^>]*>/gi, ' ')
    .replace(/<\/?(tr|li|p|div|h[1-6]|br|dt|dd|section|article|table)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : ' '
      }
      return ENTITIES[e.toLowerCase()] ?? m
    })
    .replace(/[ \t ]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

async function readCapped(res: Response): Promise<string | null> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

export async function fetchPageText(
  url: string,
  opts: { signal?: AbortSignal; lookup?: (host: string) => Promise<string[]>; fetchImpl?: typeof fetch } = {},
): Promise<WebPage | null> {
  const lookup = opts.lookup ?? resolveAll
  const doFetch = opts.fetchImpl ?? fetch
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout
  let current: URL
  try {
    current = new URL(url)
  } catch {
    return null
  }
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await allowed(current, lookup))) return null
      const res = await doFetch(current, { redirect: 'manual', signal, headers: { 'user-agent': config().OFF_USER_AGENT, accept: 'text/html,text/plain;q=0.9' } })
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        if (!loc) return null
        current = new URL(loc, current)
        continue
      }
      if (!res.ok) return null
      const type = (res.headers.get('content-type') ?? '').toLowerCase()
      const isHtml = type.includes('text/html')
      if (!isHtml && !type.includes('text/plain')) return null
      const body = await readCapped(res)
      if (body === null) return null
      return { url: current.toString(), text: isHtml ? htmlToText(body) : body }
    }
    return null
  } catch {
    return null
  }
}
