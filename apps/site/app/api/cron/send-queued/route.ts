import { NextResponse } from 'next/server'
import { logError } from '@/lib/log'
import { sendQueued } from '@/lib/waitlist'
import { cronAuthorized } from '../_auth'

// Hourly (vercel.json): mails the signups stored while the site-wide send cap was used up (see sendQueued).
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await sendQueued())
  } catch (e) {
    logError('send-queued failed', e)
    return NextResponse.json({ error: 'server' }, { status: 500 })
  }
}
