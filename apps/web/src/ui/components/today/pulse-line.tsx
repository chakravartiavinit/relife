import { Picture } from '../picture'
import { StatusWord } from '../status-word'
import type { PulseTile } from '@/core/pulse'
import { cn } from '@/ui/cn'

/**
 * One line of the Life pulse ledger: the area's glyph, the measure with its context under it, the number in
 * tabular figures on the right and the status word under that. Plain markup so a link or a button can wrap it.
 */
export function PulseLine({ tile, className }: { tile: PulseTile; className?: string }) {
  return (
    <span className={cn('grid min-h-14 grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-3 py-2', className)}>
      <Picture of="area" to={tile.slug} size={20} />
      <span className="min-w-0">
        <span className="block truncate text-body text-ink">{tile.measure}</span>
        {tile.sub ? <span className="block truncate text-small text-ink-3">{tile.sub}</span> : null}
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="num text-heading text-ink">{tile.value}</span>
        <StatusWord status={tile.status} className="text-caption" />
      </span>
    </span>
  )
}
