'use client'
// "Find on the web": the server reads a few pages, the AI lists the menu items on them, and only
// numbers that are on the page stay. Picking one keeps it as your own food and opens it for logging.
import { useEffect, useState } from 'react'
import type { CheckedItem, WebGroup } from '@/lib/webNutrition'
import { api, ApiError } from '@/lib/client/api'
import type { Food } from '@/lib/client/types'
import { useApp } from './AppProvider'
import Icon from './Icon'
import { ErrorBox, Sheet, Skeleton } from './ui'

const idOf = (i: CheckedItem) => `${i.sourceUrl}|${i.name}|${i.size ?? ''}`

export function WebLookupSheet({ query, onClose, onPicked, onDescribe }: { query: string; onClose: () => void; onPicked: (f: Food) => void; onDescribe?: () => void }) {
  const { t } = useApp()
  const [groups, setGroups] = useState<WebGroup[] | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [saving, setSaving] = useState<string | null>(null)

  useEffect(() => {
    // mounted only while open (FoodBrowser), so every lookup starts with empty state
    const ac = new AbortController()
    api<{ groups: WebGroup[] }>('/api/v1/foods/web-lookup', { body: { query }, signal: ac.signal })
      .then((r) => setGroups(r.groups))
      .catch((e) => {
        if (!ac.signal.aborted) setError(e as ApiError)
      })
    return () => ac.abort()
  }, [query])

  async function pick(item: CheckedItem) {
    setSaving(idOf(item))
    try {
      const r = await api<{ food: Food }>('/api/v1/foods/web-lookup/save', { body: { item } })
      onPicked(r.food)
    } catch (e) {
      setError(e as ApiError)
    } finally {
      setSaving(null)
    }
  }

  const macros = (i: CheckedItem) =>
    [`${i.nutrients.energy} kcal`, i.nutrients.protein != null && `${i.nutrients.protein} g P`, i.nutrients.carbohydrate != null && `${i.nutrients.carbohydrate} g C`, i.nutrients.fat != null && `${i.nutrients.fat} g F`].filter(Boolean).join(' · ')

  return (
    <Sheet open onClose={onClose} title={t('web.title')}>
      <p className="muted sm mb-3">{t('web.privacy')}</p>
      {error && <ErrorBox error={error} t={t} />}
      {!groups && !error && (
        <div role="status" aria-live="polite">
          <p className="mb-2">{t('web.looking')}</p>
          <Skeleton h={56} />
          <Skeleton h={56} />
        </div>
      )}
      {groups && groups.length === 0 && (
        <div className="mb-3">
          <p className="mb-2">{t('web.none')}</p>
          {onDescribe && <button className="btn plain" onClick={onDescribe}>{t('web.describeInstead')}</button>}
        </div>
      )}
      {groups?.map((g) => {
        const title = `${[g.brand, g.name].filter(Boolean).join(' ')}${g.size ? `, ${g.size}` : ''}`
        return (
          <section key={g.key} className="sect-b mb-3" aria-label={title}>
            <div className="lrow">
              <span className="lrow-m">
                <span className="lrow-t">{title}</span>
                {g.disagree && <span className="lrow-s">{t('web.disagree')}</span>}
              </span>
            </div>
            {g.options.map((o) => (
              <div key={o.domain} className="lrow">
                <button className="lrow-m tap text-left" style={{ flex: 1 }} disabled={!!saving} onClick={() => void pick(o)}>
                  <span className="lrow-t">{saving === idOf(o) ? t('web.saving') : macros(o)}</span>
                  <span className="lrow-s">{t('web.source', { domain: o.domain })} · {o.official ? t('web.official') : t('web.thirdParty')}</span>
                </button>
                <a className="lrow-i" style={{ '--tint': o.official ? 'var(--green)' : 'var(--orange)' } as React.CSSProperties} href={o.sourceUrl} target="_blank" rel="noreferrer noopener" aria-label={o.domain}>
                  <Icon name={o.official ? 'checkCircle' : 'globe'} />
                </a>
              </div>
            ))}
          </section>
        )
      })}
    </Sheet>
  )
}
