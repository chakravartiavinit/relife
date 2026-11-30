/**
 * One CSV cell. A value that starts with = + - @ tab or CR is evaluated as a formula by Excel, Sheets and Numbers
 * (even when quoted), and visitors choose several of these values (source, email local part), so those get a
 * leading ' that the spreadsheet shows as plain text.
 */
export function csv(v: unknown): string {
  let s = v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join(' ') : String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
