// Mask account numbers and UPI handles before data leaves the machine (LLM_MASK=false to disable).

// A long run of digits that is not part of a decimal. Runs of at least 9 digits are phone, account and card numbers;
// shorter ones are amounts and counts. A run glued to letters is an order or reference id (OD123…): left alone, so
// ids the model must copy back exactly stay unique.
// "No.0123…" and "A/c:1234…," are still masked: only the fraction of a decimal (1234.5678…) is skipped.
const LONG_DIGITS = /(?<![A-Za-z\d]|\d\.)(\d{5,})(\d{4})(?!\d|\.\d)/g

// Numbers written in groups. Plain counts, steps, weights and ranges are written the same way ("12000 12500 13000",
// "10000-15000"), so each form needs more than its shape:
// - a card is groups joined by one kind of separator in a real card layout (4-4-4-4, 4-6-5, 4-6-4, 4-4-4-4-3), starts
//   like a card (Visa 4, Mastercard 51-55 and 2221-2720, Amex 34 and 37, Discover and RuPay 6 and 8, Diners and JCB 30-39)
//   and passes the Luhn check. Order ids of 17 digits or more (Amazon's 171-1234567-1234567) are not cards: the model must
//   copy those back exactly;
// - a phone number starts with +<country code> and a separator, or is two groups of 5 (98765 43210) right after a phone
//   word (phone, mobile, call, tel, whatsapp...).
const CARD = /(?<![\w.+-])\d{4}(?:([ -])\d{4,6})(?:\1\d{3,6}){1,3}(?![\w]|\.\d)/g
const CARD_SHAPES = new Set(['4-4-4-4', '4-6-5', '4-6-4', '4-4-4-4-3'])
const CARD_START = /^(?:4|5[1-5]|2(?:2[2-9]|[3-6]|7[01]|720)|3[0-9]|6|8)/
const PHONE_PLUS = /(?<![\w.])\+\d{1,3}[ -]\d{2,5}(?:[ -]?\d{2,5}){1,3}(?![\w]|\.\d)/g
const PHONE_WORD = /\b(phone|mobile|mob|cell|call|tel|whatsapp|contact)\b([^\d\n]{0,12})(\d{5}[ -]\d{5})(?![\w]|\.\d)/gi
// An account number glued to a 1-3 letter prefix (AC123456789012), 9 to 16 digits. Longer is an order id (OD + 18 digits).
const PREFIXED = /(?<![\w-])([A-Za-z]{1,3})(\d{5,12})(\d{4})(?!\d|\.\d)/g

const digits = (s: string) => s.replace(/\D/g, '')
const luhn = (d: string) => {
  let sum = 0
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i])
    if (i % 2) { n *= 2; if (n > 9) n -= 9 }
    sum += n
  }
  return sum % 10 === 0
}
const last4 = (d: string) => `XXXX${d.slice(-4)}`
const maskCard = (w: string) => {
  const d = digits(w)
  const shape = w.split(/[ -]/).map((g) => g.length).join('-')
  return CARD_SHAPES.has(shape) && CARD_START.test(d) && luhn(d) ? last4(d) : w
}
const maskPhone = (w: string) => {
  const d = digits(w)
  return d.length >= 10 && d.length <= 15 ? last4(d) : w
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
    .replace(CARD, maskCard)
    .replace(PHONE_PLUS, maskPhone)
    .replace(PHONE_WORD, (_w, word: string, gap: string, num: string) => `${word}${gap}${last4(num)}`)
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
