// The Content-Security-Policy every page and API reply carries (next.config.ts). Enforced, and limited to the directives
// that cannot break a page: no plugins, no <base> hijack, forms post only to this origin, no framing. There is no `script-src`
// on purpose: the theme and sidebar scripts are inline and the pages are prerendered (Cache Components), so a nonce would
// make every page dynamic; a hash list would break with each build. Add it when there is a reason to.
export const CSP = ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join('; ')
