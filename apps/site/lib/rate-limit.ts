import { isIPv6 } from 'node:net'

// Windows from the plan: per network 5 submits / 10 min and 20 / day (a network is an IPv4 address or an IPv6 /48, see
// ipGroup); per email one send / 2 min and 5 / day.
export const IP_LIMITS = [
  { windowMs: 10 * 60_000, max: 5 },
  { windowMs: 24 * 60 * 60_000, max: 20 },
] as const
export const EMAIL_LIMITS = [
  { windowMs: 2 * 60_000, max: 1 },
  { windowMs: 24 * 60 * 60_000, max: 5 },
] as const

/**
 * Every mail the site sends (confirm links and "here's your spot" mails), all visitors together. Per-IP and per-address
 * limits don't bound the total once an attacker rotates networks and addresses, and mail to thousands of strangers
 * burns the sending domain. Over the cap nobody is turned away: the signup is stored and its mail waits in a queue that
 * the hourly cron drains (sendQueued in waitlist.ts), so a flood can delay real signups' mail but never lose them.
 * Raise it for a launch with WAITLIST_SENDS_PER_HOUR.
 */
export const SEND_LIMITS = [{ windowMs: 60 * 60_000, max: Number(process.env.WAITLIST_SENDS_PER_HOUR) || 200 }] as const

type Limit = { readonly windowMs: number; readonly max: number }

/** True when `attempts` (timestamps in ms, already recorded) leave no room in any window at `now`. */
export function isLimited(attempts: number[], limits: readonly Limit[], now = Date.now()): boolean {
  return limits.some((l) => attempts.filter((t) => now - t < l.windowMs).length >= l.max)
}

/**
 * What the rate limit and the referral check count as one visitor: an IPv4 address as is, an IPv6 address by its /48
 * (the block a site or a VPS customer is given, so rotating the low 80 bits, or hopping between the /64s of a /56 or
 * /48, can't dodge the limit). A household that has only a /64 shares the /48 with its neighbours: that is the price,
 * and the limits are loose enough (5 per 10 minutes) for a few of them. IPv4-mapped IPv6 counts as IPv4.
 */
export function ipGroup(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped) return mapped[1]
  if (!isIPv6(ip)) return ip
  const [head, tail = ''] = ip.split('::')
  const groups = head ? head.split(':') : []
  const rest = tail ? tail.split(':') : []
  const full = ip.includes('::') ? [...groups, ...Array(8 - groups.length - rest.length).fill('0'), ...rest] : groups
  return `${full.slice(0, 3).map((g) => parseInt(g, 16).toString(16)).join(':')}::/48`
}
