import { connection } from 'next/server'
import { healthReport } from '@/core/health-report'

export async function GET(req: Request) {
  await connection()
  return healthReport(req)
}
