import type { MoneyView } from '@/core/today'
import { cn } from '@/ui/cn'
import { SectionLabel } from '../card'
import { Fold } from '../fold'
import { StatusRow } from '../status-row'
import { StatusWord } from '../status-word'

const money = (name: string) => ({ of: 'merchant', name }) as const

/**
 * Money today as a ruled section: what was spent against a usual day as the block's one figure, under a `Spent today`
 * rule with its status word. The payments and what renews this week fold under it (each payment opens its Peek, an
 * uncategorised one says so, one typed into Capture is tagged).
 */
export function MoneyToday({ v, className }: { v: MoneyView; className?: string }) {
  const count = v.payments.length + v.more
  const last = v.payments[0]
  const soon = v.renewals.filter((r) => r.soon)
  const renews = soon.length ? `${soon[0].name} renews ${soon[0].when.toLowerCase()}` : v.renewals.length ? `${v.renewals.length} renew${v.renewals.length === 1 ? 's' : ''} this week` : 'nothing renews this week'
  const title = count ? `${count} payment${count === 1 ? '' : 's'}` : 'No payments yet'
  return (
    <section aria-labelledby="money-today" className={cn('flex flex-col gap-2', className)}>
      <SectionLabel rule id="money-today" action={v.status ? <StatusWord status={v.status} /> : undefined}>Spent today</SectionLabel>
      <p className="font-display text-figure text-ink">{v.total}</p>
      {v.versus ? <p className={cn('text-small text-ink-3', v.versus.bad && 'font-medium text-bad-ink')}>{v.versus.text}</p> : null}
      <div className="mt-1 border-t border-divider pt-1">
        <Fold title={title} summary={`${last ? `${last.name}${count > 1 ? ` and ${count - 1} more` : ''} · ` : ''}${renews}`}>
          {count ? (
            <ul className="pb-1">
              {v.payments.map((p) => (
                <li key={p.id}>
                  <StatusRow
                    picture={money(p.logo)} name={<>{p.name}{p.typed ? <span className="ms-2 rounded-full bg-surface-2 px-1.5 text-label font-normal text-ink-3">typed</span> : null}</>}
                    line={<>{p.sub}{p.needsCategory ? <>{p.sub ? ' · ' : ''}<span className="font-medium text-warn-ink">needs a category</span></> : null}</>}
                    peek={{ type: 'txn', id: p.id }} trailing={<span className="text-body font-medium text-ink tabular-nums">{p.amount}</span>}
                  />
                </li>
              ))}
              {v.more ? <li className="pt-1 text-caption text-ink-3">and {v.more} more</li> : null}
            </ul>
          ) : null}
          <h3 className="mt-2 mb-0.5 text-small font-medium text-ink-3">Renews this week</h3>
          {v.renewals.length ? (
            <ul>
              {v.renewals.map((r) => (
                <li key={r.id}>
                  <StatusRow
                    picture={money(r.name)} name={r.name} line={<span className={cn(r.soon && 'font-medium text-warn-ink')}>{r.when} · {r.weekday} {r.day}</span>}
                    peek={{ type: 'routine', id: r.id }} trailing={r.amount ? <span className="text-body font-medium text-ink tabular-nums">{r.amount}</span> : undefined}
                  />
                </li>
              ))}
            </ul>
          ) : <p className="pb-2 text-small text-ink-3">Nothing renews in the next 7 days.</p>}
        </Fold>
      </div>
    </section>
  )
}
