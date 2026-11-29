import Link from 'next/link'
import type { TomorrowRow } from '@/core/day-plan'
import { Picture } from '../picture'

/** After the day is done: tomorrow's first two routines and the next renewal, as ruled rows with the time in the margin, so the evening ends knowing what comes first. */
export function TomorrowCard({ date, rows, renewal }: { date: string; rows: TomorrowRow[]; renewal?: { name: string; amount?: string; when: string } }) {
  if (!rows.length && !renewal) return null
  return (
    <section aria-labelledby="tomorrow-h">
      <header className="mb-2 flex items-baseline justify-between gap-3">
        <h2 id="tomorrow-h" className="font-display text-heading text-ink">Tomorrow</h2>
        <span className="text-caption text-ink-3 tabular-nums">{date}{rows.length ? ` · ${rows.length === 1 ? '1 planned' : 'first two'}` : ''}</span>
      </header>
      <ul className="flex flex-col">
        {rows.map((r) => (
          <li key={`${r.time}|${r.name}`} className="flex min-h-14 items-center gap-3 border-t border-divider">
            <span className="w-12 shrink-0 text-small text-ink-3 tabular-nums">{r.time}</span>
            <Picture of="routine" name={r.name} kind={r.kind} area={r.area} size={32} />
            <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">{r.name}</span>
          </li>
        ))}
        {renewal ? (
          <li className="flex min-h-10 items-center justify-between gap-3 border-t border-divider text-small">
            <span className="min-w-0 truncate text-ink-2">{renewal.name} renews {renewal.when}</span>
            <span className="flex shrink-0 items-center gap-3">
              {renewal.amount ? <span className="text-ink-3 tabular-nums">{renewal.amount}</span> : null}
              <Link href="/wealth/subscriptions" className="font-medium text-ink-2 underline decoration-ink/30 underline-offset-4 hover:text-ink focus-visible:outline-2 focus-visible:outline-pill">Review</Link>
            </span>
          </li>
        ) : null}
      </ul>
    </section>
  )
}
