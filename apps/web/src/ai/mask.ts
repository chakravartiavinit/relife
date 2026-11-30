// Mask account numbers and UPI handles before data leaves the machine (LLM_MASK=false to disable).

// A long run of digits that is not part of a decimal. Runs of at least 9 digits are phone, account and card numbers;
// shorter ones are amounts and counts. A run glued to letters is an order or reference id (OD123…): left alone, so
// ids the model must copy back exactly stay unique.
// "No.0123…" and "A/c:1234…," are still masked: only the fraction of a decimal (1234.5678…) is skipped.
const LONG_DIGITS = /(?<![A-Za-z\d]|\d\.)(\d{5,})(\d{4})(?!\d|\.\d)/g

// Numbers written in groups. A card is groups of 4 to 6 digits (4-4-4-4, 4-6-5) joined by spaces or dashes; a phone number
// starts with + and a country code, or is two groups of 5 (98765 43210). Order ids of 17 digits or more (Amazon's
// 171-1234567-1234567) are not cards: the model must copy those back exactly.
const CARD = /(?<![\w.+-])\d{4}(?:[ -]\d{4,6}){2,4}(?![\w]|\.\d)/g
const PHONE = /(?<![\w.])(?:\+\d{1,3}(?:[ -]?\d{2,5}){2,4}|\d{5}[ -]\d{5})(?![\w]|\.\d)/g
// An account number glued to a 1-3 letter prefix (AC123456789012), 9 to 16 digits. Longer is an order id (OD + 18 digits).
const PREFIXED = /(?<![\w-])([A-Za-z]{1,3})(\d{5,12})(\d{4})(?!\d|\.\d)/g

const digits = (s: string) => s.replace(/\D/g, '')
const hide = (whole: string, from: number, to: number) => {
  const d = digits(whole)
  return d.length >= from && d.length <= to ? `XXXX${d.slice(-4)}` : whole
}

/** `json`: the text is serialised JSON, where a bare number ("netWorth":100000000) is a value, not an identifier. */
export function mask(text: string, json = false): string {
  if (process.env.LLM_MASK === 'false') return text
  return text
    .replace(LONG_DIGITS, (whole, a: string, b: string, at: number, all: string) => {
      // After a key (`":`), `[` or `,`, and before `,`, `}` or `]`: a JSON value. A "A/c:1234…," in a sentence is not.
      if (json && (all[at - 1] === ':' ? all[at - 2] === '"' : /[[,]/.test(all[at - 1] ?? '')) && /[,}\]]/.test(all[at + whole.length] ?? '')) return whole
      return `${'X'.repeat(Math.min(a.length, 4))}${b}`
    })
    .replace(CARD, (w) => hide(w, 13, 19))
    .replace(PHONE, (w) => hide(w, 10, 15))
    .replace(PREFIXED, (_w, prefix: string, a: string, b: string) => `${prefix}XXXX${b}`)
    .replace(/\b([a-z0-9._-]{2})[a-z0-9._-]*@([a-z]{2,})\b/gi, '$1…@$2')
}

/** `mask` for a value that is sent as JSON (tool results): same rules, same shape back. */
export function maskValue<T>(value: T): T {
  if (process.env.LLM_MASK === 'false' || value === undefined) return value
  return JSON.parse(mask(JSON.stringify(value), true))
}

const maskContent = (content: unknown): unknown =>
  typeof content === 'string' ? mask(content, true)
    : Array.isArray(content) ? content.map((part) => (part && typeof part === 'object' && typeof part.text === 'string' ? { ...part, text: mask(part.text, true) } : part))
      : content
const maskMessage = (m: unknown): unknown => (m && typeof m === 'object' && 'content' in m ? { ...m, content: maskContent((m as { content: unknown }).content) } : m)
const maskText = (v: unknown): unknown => (typeof v === 'string' ? mask(v, true) : Array.isArray(v) ? v.map(maskMessage) : maskMessage(v))

/**
 * What every model call goes through (`generate()`): the system text, prompt and messages are masked here, so no call site
 * can forget it. Masking again what a caller already masked changes nothing. Serialised JSON in the text (a digest) keeps
 * its bare numbers, as in `mask(text, true)`. Tool results are masked where the tools are made (`maskValue`).
 */
export function maskCall<T extends { system?: unknown; prompt?: unknown; messages?: unknown }>(args: T): T {
  if (process.env.LLM_MASK === 'false') return args
  const out: Record<string, unknown> = { ...args }
  for (const k of ['system', 'prompt', 'messages'] as const) if (args[k] !== undefined) out[k] = maskText(args[k])
  return out as T
}
