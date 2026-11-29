import Link from 'next/link'
import type { Connected } from '@/domain/life-status'
import { buttonLinkClass } from '../button'
import { Card } from '../card'
import { Connection } from '../connection'

/**
 * "How they connect": up to two connections that cross areas (a change with its partner, a link), each with its two lines.
 * One card, because the two sparklines read as one object: they are compared with each other.
 */
export function ConnectionsCard({ items, today }: { items: Connected[]; today: string }) {
  if (!items.length) return null
  return (
    <Card aria-labelledby="connect-h" className="px-5 py-4">
      <header className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id="connect-h" className="font-display text-heading text-ink">How they connect</h2>
        <Link href="/coach/patterns" className={buttonLinkClass('text-small', { target: true })}>More in Coach</Link>
      </header>
      <div className="flex flex-col">
        {items.map((c, i) => (
          <div key={i} className={i ? 'mt-4 border-t border-divider pt-4' : undefined}>
            <Connection {...('link' in c ? { link: c.link } : { change: c.change })} today={today} spark />
          </div>
        ))}
      </div>
    </Card>
  )
}
