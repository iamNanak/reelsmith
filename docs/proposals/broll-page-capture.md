# Proposal: page screenshots for receipt beats

Status: proposed, needs a lead OK (new dependency). Not built.

## Why

Receipt beats today render our own `receipt-card` from a page's public metadata (OpenGraph,
Twitter card, JSON-LD) or an official oEmbed. That is accurate and light, but some stories are
better shown as the page itself (a headline with its masthead).

## What it would be

- A `PageCapturer` port in `packages/mcp`: `capture(url, { crop: 'headline' | 'post' })` →
  a PNG and a provenance record, beside the metadata receipts in `<assets>/receipts`.
- Adapter: headless Chromium through `playwright-core` (Apache-2.0), using a browser the user
  installs on request (`npx playwright install chromium`, an optional download, never bundled).
- Rules, same as the desk: public pages only, robots.txt first, no logins or stored cookies,
  a generic user agent, one host at a time. Decline consent banners (the "reject"/"necessary only"
  button) and never accept terms. Crop to the headline or post box found from the page's own
  metadata; never capture other people's names or avatars in chats.
- Off by default; `source_broll` would offer it per beat as `capture: true`.

## Open questions for the lead

1. Is `playwright-core` (Apache-2.0) plus an on-request Chromium download acceptable?
2. Should captures be allowed for sites whose terms forbid automated access even when robots.txt
   allows the path? (Proposal: no; keep a deny list.)
