import { emailKey } from './email-key'

/**
 * No credit for a signup that is probably the referrer themselves: the same mailbox under another alias
 * (a+1@, a.b@gmail.com) or the same network (IP hash), however long ago the referrer joined.
 * Shared networks (a household, an office) lose referrals too; that is the price of a check that can't be waited out.
 */
export function isSelfReferral(p: { referrerEmail: string; referrerIpHash: string | null; email: string; ipHash: string }): boolean {
  return emailKey(p.referrerEmail) === emailKey(p.email) || (p.referrerIpHash !== null && p.referrerIpHash === p.ipHash)
}

/** Mail providers where many unrelated people share one domain, so a shared domain says nothing. */
const PUBLIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.net',
  'mail.com', 'zoho.com', 'yandex.com', 'fastmail.com', 'hey.com',
])
/** Friends credited to one referrer from one private domain (a catch-all domain mints unlimited addresses). */
export const MAX_REFERRALS_PER_DOMAIN = 2

// A second-level label that is a category under a country code (co.uk, com.au, ac.in), not a name anyone registers.
const CATEGORY = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go'])

/**
 * The domain a mailbox owner registered: the last two labels, or three under a category such as co.uk. A catch-all
 * domain answers for every subdomain too (a@x.example.com, b@y.example.com), so those count as one.
 * A small rule, not the public-suffix list: an exotic suffix falls back to its last two labels, which only makes the check stricter.
 */
export function registeredDomain(email: string): string {
  const labels = email.slice(email.lastIndexOf('@') + 1).toLowerCase().split('.').filter(Boolean)
  const keep = labels.length >= 3 && labels.at(-1)!.length === 2 && CATEGORY.has(labels.at(-2)!) ? 3 : 2
  return labels.slice(-keep).join('.')
}

/**
 * No credit when the friends this referrer already has (pending or confirmed) look farmed: one network (ipGroup, so an
 * IPv6 /48) gives a referrer one friend, and one non-public registered domain gives at most MAX_REFERRALS_PER_DOMAIN.
 * Colleagues and housemates beyond that lose credit; that is the price of limits an attacker can't buy around with a
 * catch-all domain or a few IPs.
 */
export function isFarmedReferral(earlier: { email: string; ipHash: string | null }[], p: { email: string; ipHash: string }): boolean {
  if (earlier.some((f) => f.ipHash === p.ipHash)) return true
  const d = registeredDomain(p.email)
  return !PUBLIC_DOMAINS.has(d) && earlier.filter((f) => registeredDomain(f.email) === d).length >= MAX_REFERRALS_PER_DOMAIN
}
