import Link from 'next/link'
import type { AreaDef } from '@/core/areas'
import { loadDayPlan } from '@/core/day-plan'
import type { User } from '@/core/user'
import { Agenda, Goals } from '../agenda'
import { SectionLabel } from '../card'
import { NewScheduleButton } from '../forms/schedule-form'
import { RoutinesCard } from '../category/routines-card'
import { AreaKpiStrip } from './area-layout'
import { CardLink } from './card-link'

/**
 * Today's routines of one area with the check-off right here: quantity goals first (water +250), then the rows
 * by time of day. Both come from the same day plan as Today and Capture, so a tap here shows there too.
 * `foot` sits at the bottom of the card (the Overview puts its sources line there). On a phone, with `foot` given (the
 * Overview), only the next two open routines show and "N more today" opens the rest (counting open ones only); from 640px the whole list shows.
 */
export async function TodayRoutines({ user, def, title = 'Today’s routines', compact = true }: { user: User; def: AreaDef; title?: string; /** On a phone only the next two open routines show, and "N more today" opens the rest. The Routines tab shows all. */ compact?: boolean }) {
  const plan = await loadDayPlan(user)
  const rows = plan.rows.filter((r) => r.area === def.category)
  const goals = plan.goals.filter((g) => g.area === def.category)
  const total = rows.length + goals.length
  const done = rows.filter((r) => r.status === 'done').length + goals.filter((g) => g.value >= g.target).length
  return (
    <section aria-labelledby="today-routines" className="flex flex-col gap-3">
      <SectionLabel rule id="today-routines" action={<CardLink href={`/${def.slug}/routines`}>All routines</CardLink>}>{title}</SectionLabel>
      {total ? (
        <>
          <p className="-mt-1 text-small text-ink-3 tabular-nums">{done} of {total} done</p>
          {goals.length ? <div className={rows.length ? 'border-b border-divider pb-5' : undefined}><Goals rows={goals} /></div> : null}
          {rows.length ? <Agenda rows={rows} phoneOpen={compact ? 2 : undefined} /> : null}
        </>
      ) : (
        <p className="text-small text-ink-3">Nothing due today. <Link href={`/${def.slug}/routines`} className="font-medium text-ink-2 underline decoration-ink/30 underline-offset-4 hover:text-ink">See every routine</Link></p>
      )}
    </section>
  )
}

/** The Routines tab: today's check-off, every routine with its 14-day strip, and a new routine pre-set to this area. */
export async function AreaRoutines({ user, def, today }: { user: User; def: AreaDef; today: string }) {
  return (
    <div className="flex flex-col gap-6">
      <AreaKpiStrip def={def} />
      <div className="flex justify-end"><NewScheduleButton today={today} category={def.category!} /></div>
      <TodayRoutines user={user} def={def} title="Today" compact={false} />
      <RoutinesCard user={user} category={def.category!} title="All routines & medicines" />
    </div>
  )
}
