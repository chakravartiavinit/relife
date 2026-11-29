import type { Medal } from '@/domain/xp'
import { cn } from '../cn'

// Level, medals and achievements. Server components; data comes from core/xp.ts.

export const MEDAL_COLOR: Record<Medal | 'bronze' | 'silver' | 'gold', string> = {
  bronze: 'var(--medal-bronze)',
  silver: 'var(--medal-silver)',
  gold: 'var(--medal-gold)',
  sakura: 'var(--medal-sakura)',
}

/** A flat medal in its tier colour: a disc with a ring and a star. Without a medal it shows an empty ring. */
export function MedalDisc({ medal, size = 28, label }: { medal: Medal | null; size?: number; label?: string }) {
  if (!medal) {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} role="img" aria-label={label ?? 'No medal yet'} className="shrink-0 text-ink-3">
        <circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
      </svg>
    )
  }
  const c = MEDAL_COLOR[medal]
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} role="img" aria-label={label ?? `${medal} medal`} className="shrink-0">
      <circle cx="16" cy="16" r="14" style={{ fill: c }} />
      <circle cx="16" cy="16" r="10.5" fill="none" strokeWidth="1.2" style={{ stroke: `color-mix(in oklch, ${c} 45%, white)` }} />
      <path d="m16 9.7 1.8 3.7 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6Z" style={{ fill: `color-mix(in oklch, ${c} 35%, white)` }} />
    </svg>
  )
}

/** Every title as a stepped track: passed, current, ahead. */
export function TitleTrack({ level, titles }: { level: number; titles: { level: number; title: string }[] }) {
  const current = [...titles].reverse().find((t) => level >= t.level)!
  const ci = titles.indexOf(current)
  // Phones show four titles around the current one (one before, two after) so labels never touch; wider screens show all.
  const lo = Math.max(0, Math.min(ci - 1, titles.length - 4))
  return (
    <div className="pb-1 md:pb-5">
      <ol aria-label="Titles" className="flex">
        {titles.map((t, i) => {
          const reached = level >= t.level
          const isCurrent = t === current
          const far = i < lo || i > lo + 3
          return (
            <li key={t.level} className={cn('relative flex flex-1 flex-col items-center text-center', far && 'max-md:hidden')} aria-current={isCurrent ? 'step' : undefined}>
              {i > 0 ? <span aria-hidden className={cn('absolute top-[15px] right-1/2 left-[-50%] h-[2px] rounded-full', i === lo && 'max-md:hidden', reached ? 'bg-ink' : 'bg-ink/[0.1]')} /> : null}
              <span className={cn(
                'relative z-10 grid size-8 place-items-center rounded-full text-caption font-medium tabular-nums',
                isCurrent ? 'bg-pill text-white shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--pill)]' : reached ? 'bg-ink text-bg' : 'bg-surface text-ink-3 shadow-[inset_0_0_0_1.5px_var(--hairline)]',
              )}>
                {t.level}
              </span>
              <span className={cn('mt-2 text-caption leading-tight', i % 2 === 1 && 'md:mt-7', isCurrent ? 'font-medium text-ink' : reached ? 'text-ink-2' : 'text-ink-3')}>{t.title}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

