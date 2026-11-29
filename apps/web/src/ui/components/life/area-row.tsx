import { areaHref, type AreaDef } from '@/core/areas'
import type { ActivityKind } from '@/domain/activity'
import type { Status } from '@/domain/status-of'
import { Skeleton } from '../card'
import { LevelBar } from '../capsule'
import { StatusRow } from '../status-row'
import { ShareBar } from './time-tile'

export type RowData = {
  def: AreaDef
  status: Status
  /** One plain line: the week's biggest change in this area, else its brief. */
  line: string
  /** The area's level and how far to the next; Time has none. */
  level?: { level: number; progress: number }
  /** Time only: the week's laptop time by kind, drawn as one share bar. */
  kinds?: { kind: ActivityKind; seconds: number }[]
}

/** The height of a loaded row, so the ledger does not move when the numbers arrive. */
export const RowSkeleton = () => <Skeleton className="h-14 rounded-md" />

/** The one grid of the ledger: glyph, name with its line, level, status, chevron. The head row above the rows uses the same columns. */
export const LEDGER_COLS = '@md:grid-cols-[32px_minmax(0,1fr)_9.5rem_5.5rem_16px]'

/**
 * One area as a ledger row: its glyph, name with one plain line, the level as a number beside a continuous bar (Time: its
 * share bar), the status word and a chevron to the area page. The level sits in its own column from 448px of page; below
 * that it moves under the line. The numbers, trends and week dots live on the area page and its Peek.
 */
export function AreaRow({ d }: { d: RowData }) {
  const { def, level, kinds } = d
  const bar = level
    ? (
      <span className="flex items-center gap-2.5">
        <span className="num w-5 shrink-0 text-end text-body text-ink">{level.level}</span>
        <LevelBar value={level.progress} max={1} size="sm" color={def.color} label={`${def.title} level ${level.level} progress`} className="flex-1" />
      </span>
    )
    : kinds?.length ? <ShareBar kinds={kinds} /> : null
  return (
    <StatusRow
      picture={{ of: 'area', to: def.slug }} pictureSize={32} href={areaHref(def)} status={d.status} line={d.line}
      name={<>{def.title}{level ? <span className="ms-2 text-small font-normal text-ink-3 tabular-nums @md:hidden">Lv {level.level}</span> : null}</>}
      meta={bar ?? undefined}
      under={bar ? (level ? <LevelBar value={level.progress} max={1} size="sm" color={def.color} label={`${def.title} level ${level.level} progress`} /> : <ShareBar kinds={kinds!} />) : undefined} underClass="@md:hidden"
    />
  )
}
