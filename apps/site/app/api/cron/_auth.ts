import { timingSafeEqual } from 'node:crypto'

/** Vercel Cron sends CRON_SECRET as a bearer token. Without the secret nothing is authorized. */
export function cronAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(req.headers.get('authorization') ?? '')
  const want = Buffer.from(`Bearer ${secret}`)
  return given.length === want.length && timingSafeEqual(given, want)
}
