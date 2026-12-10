---
'@reelsmith/viz': minor
---

Five B-roll graphics for the B-roll director: `key-word` (one spoken word, big in accent),
`short-list` (2–4 bullets building in one by one, fits a lower plate on 9:16), `process-flow`
(2–5 named stages joined by arrows that draw on; a column on tall frames, a row on wide),
`versus` (two named sides with up to 3 points each and "vs" between) and `receipt-card` (our own
plain card for a real public post, headline or chat, with its source, date and url). Items in a
sequence appear across the spoken span and are all on screen by the stressed word; text that
cannot fit is reported as `TEXT_TOO_LONG` or `TOO_DENSE`.
On a 9:16 cover `receipt-card` fills the frame: the card is 85% of the frame wide (kept in the
box), centred above the captions, with the headline about twice its old size and the post text
and chat scaled up, all fitted; optional `image` (the lead picture, og:image, an image path drawn
edge to edge at the top, shrunk or dropped before the text shrinks) and `logo` (the site icon, an
image path drawn left of the source). When a long headline above a caption band leaves no room for the
picture on top, it fills the frame behind the card, dimmed, under a near-opaque plate; the card gives
up its bottom gap before reporting text as too long.
`short-list` on a full-screen or split cover fits its items from 2.5x the label size down
(bullets and gaps scale with them) and centres the list; each item now appears as its first word
is spoken, from the new optional `Motion.spoken` (the anchored words in local ms), falling back to
the even spread when the word is not heard. All items share one size.
