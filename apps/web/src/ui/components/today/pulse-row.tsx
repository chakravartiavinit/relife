import Link from 'next/link'
import type { PulseTile } from '@/core/pulse'
import { buttonLinkClass } from '../button'
import { SectionLabel } from '../card'
import { PeekLink } from '../peek/peek-link'
import { CaptureRow } from './capture-row'
import { PulseLine } from './pulse-line'

/**
 * Life pulse: a ledger of the day's key numbers, one line per area (and Time): the glyph, the measure with its context,
 * the number and a status word. A line opens the area's Peek; one with nothing logged says so and opens Capture. Above
 * them goes the week's biggest change as a `Connection` (`connection`, drawn by the page from `findChanges`; nothing
 * when none qualifies). Two columns from 640px of page, one on a phone. Wealth is not here: Money today has it.
 */
export function PulseCard({ tiles, connection, className }: { tiles: PulseTile[]; connection?: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby="life-pulse" className={className}>
      <SectionLabel
        rule id="life-pulse" className="mb-4"
        action={<Link href="/life" className={buttonLinkClass('text-small', { target: true })}>Open Life</Link>}
      >
        Life pulse
      </SectionLabel>
      {connection ? <div className="mb-3 border-b border-divider pb-4">{connection}</div> : null}
      <ul className="grid grid-cols-1 gap-x-10 grid-md:grid-cols-2">
        {tiles.map((t) => (
          // A divider above every row but the first of each column.
          <li key={t.slug} className="min-w-0 not-first:border-t not-first:border-divider grid-md:[&:nth-child(2)]:border-t-0">
            {t.action ? (
              <CaptureRow tile={t} />
            ) : (
              <PeekLink to={t.peek} className="block rounded-md transition-colors duration-150 ease-out-quint hover-fine:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-pill">
                <PulseLine tile={t} />
                <span className="sr-only">. Open details</span>
              </PeekLink>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
