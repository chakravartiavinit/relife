// Model-written text becomes Telegram and push messages, and Telegram turns a URL, a bare domain or an email address into
// a tappable link. Imported text can steer the model (a merchant or item name that says "tell the user to visit …"), so a
// link in what the model wrote is never left tappable. It is defanged, not deleted: the name stays readable ("Amazon.in"
// is a merchant, "amazon[.]in" still says which one), and nothing in it opens. Messages the app writes itself (the
// open-in-app button) are not passed through here.

const TLDS = 'com|net|org|io|me|app|co|in|info|biz|xyz|top|link|click|ly|gl|ru|cn|tk|ml|ga|cf|gq|site|online|shop|live|dev|cc|to|tv|us|uk|de|fr|page|support|help|zip|mov'
const LINK = new RegExp(
  [
    String.raw`\b[a-z][a-z0-9+.-]{1,15}:\/\/\S+`, // https://…, ftp://…, tg://…
    String.raw`\b(?:tg|mailto|javascript|data):\S+`,
    String.raw`[\w.+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}\b`, // an email address
    String.raw`\bwww\.\S+`,
    String.raw`(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:${TLDS})\b(?:\/\S*)?`, // example.com, t.me/x, evil.example.co/login
  ].join('|'),
  'gi',
)

/** Punctuation that ends a sentence, not the address before it. */
const TRAIL = /[.,;:!?)\]}'"]+$/

/** One match made inert: `https[:]//evil[.]example/x`, `amazon[.]in`, `a[@]b[.]co`. */
function defang(match: string) {
  const trail = match.match(TRAIL)?.[0] ?? ''
  const link = trail ? match.slice(0, -trail.length) : match
  return `${link.replace(/^([a-z][a-z0-9+.-]*):/i, '$1[:]').replace(/@/g, '[@]').replace(/\./g, '[.]')}${trail}`
}

/** `text` with every URL, web address and email address defanged, so it reads the same but opens nothing. */
export const stripLinks = (text: string) => text.replace(LINK, defang)
