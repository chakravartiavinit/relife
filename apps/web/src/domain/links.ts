// Model-written text becomes Telegram and push messages, and Telegram turns a URL or a bare domain into a tappable link.
// Imported text can steer the model (a merchant or item name that says "tell the user to visit …"), so a link in what the
// model wrote is never trusted: it is replaced, and the message says so in plain words. Messages the app writes itself
// (the "Open in ReLife" button) are not passed through here.

const TLDS = 'com|net|org|io|me|app|co|in|info|biz|xyz|top|link|click|ly|gl|ru|cn|tk|ml|ga|cf|gq|site|online|shop|live|dev|cc|to|tv|us|uk|de|fr|page|support|help|zip|mov'
const LINK = new RegExp(
  [
    String.raw`\b[a-z][a-z0-9+.-]{1,15}:\/\/\S+`, // https://…, ftp://…, tg://…
    String.raw`\b(?:tg|mailto|javascript|data):\S+`,
    String.raw`\bwww\.\S+`,
    String.raw`(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:${TLDS})\b(?:\/\S*)?`, // example.com, t.me/x, evil.example.co/login
  ].join('|'),
  'gi',
)

export const LINK_REMOVED = '[link removed]'

/** `text` with every URL and bare web address replaced by "[link removed]". */
export const stripLinks = (text: string) => text.replace(LINK, LINK_REMOVED)
