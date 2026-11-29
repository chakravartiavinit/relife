'use client'

import brand from '@relife/brand/brand.json'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { trail } from '@/domain/routes'
import { Breadcrumb, BreadcrumbEllipsis, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/ui/beui/motion/breadcrumb'
import { openCapture, prefetchCapture } from '../capture/capture-data'
import { Wordmark } from '../logo'

// Top bar. Laptop (≥ lg): sticky, `--topbar-h` tall, opaque with a ruled baseline: the breadcrumb on the left, the Capture
// field on the right, where the page's right column starts. The sync dot, Coach count and level avatar live in the sidebar
// there. Phone: 56px, wordmark and the two status pieces (sync, avatar); it scrolls away.
// The breadcrumb takes the rest of the row and never runs into the Capture field; what does not fit it folds (see Crumbs).

/** `--topbar-h` tall (it also sets where the Sheet panel starts). */
export function TopBar({ date }: { date: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 hidden h-[var(--topbar-h)] grid-cols-[minmax(0,1fr)_minmax(240px,400px)] items-center gap-8 border-b border-divider bg-bg pr-10 pl-7 lg:grid">
      <Suspense fallback={null}><Crumbs date={date} /></Suspense>
      <CaptureField />
    </header>
  )
}

/** Phone: wordmark → Today on the left, sync dot and the avatar (→ You) on the right. `extra` is the mock badge. */
export function PhoneTopBar({ sync, avatar, extra }: { sync: ReactNode; avatar: ReactNode; extra?: ReactNode }) {
  return (
    <header className="flex h-14 items-center justify-between lg:hidden">
      <Link href="/" aria-label={`${brand.name}, Today`} className="relative rounded-sm after:absolute after:inset-[-6px] after:content-[''] focus-visible:outline-2 focus-visible:outline-pill"><Wordmark className="h-7" /></Link>
      <div className="-mr-2 flex items-center">{extra}{sync}{avatar}</div>
    </header>
  )
}

/**
 * Today shows the date next to its name; deeper pages show where you are: Life › Wealth › Spending. The page you are on is the
 * crumb that matters, so it is never squeezed to fit: when the left column is short the trail gives up its other crumbs in steps,
 * `You › Settings › Devices › Phone` → `You › … › Phone` → `… › Phone` → `Phone`, and only the last step lets the name truncate.
 * The hidden crumbs stay one hover or tap away in the `…`. The step is the first one whose trail fits the column, found after
 * layout and before paint, and again when the column or the page changes.
 */
const LAST_STEP = 3

function Crumbs({ date }: { date: ReactNode }) {
  const path = usePathname()
  const crumbs = trail(path)
  const last = crumbs.at(-1)
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const [fit, setFit] = useState({ key: '', step: 0 })
  const key = `${path}|${room}`
  const step = fit.key === key ? fit.step : 0

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setRoom(Math.round(el.clientWidth)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    const ol = box.current?.querySelector('ol')
    if (!ol || step >= LAST_STEP) return
    // Only crumbs that take room: one leaving the page is already out of the flow.
    const right = Math.max(0, ...[...ol.children].filter((c) => getComputedStyle(c).position !== 'absolute').map((c) => (c as HTMLElement).offsetLeft + (c as HTMLElement).offsetWidth))
    if (right > ol.clientWidth) setFit({ key, step: step + 1 })
  }, [key, step])

  if (!last) return <div ref={box} className="min-w-0" />
  const n = crumbs.length
  const link = (c: (typeof crumbs)[number], i: number) => (
    <BreadcrumbItem key={c.path} className="shrink-0">
      {i > 0 ? <BreadcrumbSeparator /> : null}
      <BreadcrumbLink href={c.path} render={(p) => <Link {...p} href={c.path} />} className="text-ink-3">{c.label}</BreadcrumbLink>
    </BreadcrumbItem>
  )
  const page = (i: number) => (
    <BreadcrumbItem key={last.path} className={step === LAST_STEP ? 'min-w-0' : 'shrink-0'}>
      {i > 0 ? <BreadcrumbSeparator /> : null}
      <BreadcrumbPage className="block truncate text-body font-medium">{last.label}</BreadcrumbPage>
    </BreadcrumbItem>
  )
  // What each step shows: the crumbs from `keep` on stay, the ones before `hide` fold into the `…`.
  const hidden = step === 0 || n < 2 ? 0 : step === 1 ? (n > 2 ? n - 2 : 0) : n - 1
  const items = step === LAST_STEP ? [page(0)] : step === 0 || hidden === 0 ? crumbs.map((c, i) => (c === last ? page(i) : link(c, i))) : [
    ...(step === 1 ? [link(crumbs[0], 0)] : []),
    <BreadcrumbItem key="breadcrumb-overflow">
      {step === 1 ? <BreadcrumbSeparator /> : null}
      <BreadcrumbEllipsis>{crumbs.slice(step === 1 ? 1 : 0, -1).map((c, i) => link(c, step === 1 ? i + 1 : i))}</BreadcrumbEllipsis>
    </BreadcrumbItem>,
    page(1),
  ]
  return (
    <div ref={box} className="min-w-0">
      <Breadcrumb>
        <BreadcrumbList maxItems={step === 0 ? 4 : Infinity} className="flex-nowrap overflow-hidden text-body">
          {items}
          {path === '/' && date ? <li className="ml-2 text-small whitespace-nowrap text-ink-3 tabular-nums">{date}</li> : null}
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  )
}

/**
 * The one visible "do anything" entry: a button styled as a field. Click, ⌘K, or just typing opens Capture, and the
 * first character typed carries into its input. Up to 400px, 36px tall plus a 40px+ hit area. Hovering or focusing it starts
 * fetching Capture's suggestions.
 */
function CaptureField() {
  return (
    <button
      type="button"
      data-tour="command"
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      onClick={() => openCapture()}
      onPointerEnter={prefetchCapture}
      onFocus={prefetchCapture}
      onKeyDown={(e) => { if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== ' ') { e.preventDefault(); openCapture(e.key) } }}
      className="relative flex h-9 w-full items-center gap-2.5 rounded-md bg-surface pr-1.5 pl-3 text-left text-small text-ink-3 shadow-1 transition-[color,background-color] duration-150 ease-out-quint after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] hover-fine:bg-surface-2 hover-fine:text-ink-2 focus-visible:outline-2 focus-visible:outline-pill"
    >
      <Plus aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
      <span className="flex-1 truncate">Log, check off or ask</span>
      <kbd className="rounded-xs px-1.5 text-caption leading-5 font-medium text-ink-3 shadow-[inset_0_0_0_1px_var(--hairline),inset_0_-1px_0_var(--hairline)]">⌘K</kbd>
    </button>
  )
}
