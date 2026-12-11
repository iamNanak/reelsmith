# Proposal: a smaller text floor for quoted receipt cards

Status: proposed (needs a lead's decision; the brief's 4% rule is unchanged on this branch).

## Why

The reference reel's receipt stage (a news card with a quoted excerpt, the spoken words
highlighted) sets its text at about 1.6–1.9% of the frame height at 1080×1920: the source line
about 29 px, the headline about 36 px, the excerpt about 31 px. The brief's floor is 4% (77 px).
At 77 px a 92%-wide card holds about 20 characters a line, so above the caption band (about
920 px of room) a quoted card fits roughly 9 lines in all: the source and date (2 lines), a
headline cut to about 45 characters (3 lines) and an excerpt of about 60 characters (4 lines).
The reference shows a full two-line headline and a 150–200 character excerpt.

## What this branch does

No schema change. The card keeps the 4% floor everywhere; source_broll tries quoted cards from
200 characters of excerpt down to 60 and cuts the headline to 45 before it falls back to the
plain card. The excerpt is always the page's own words, cut at the ends with "…".

## Proposal

Allow quoted receipt text (the `excerpt` and the meta line, not the headline) down to 2.2% of
the frame height (43 px at 1920), the way decision 0012 lets the translated caption line shrink
to 60 px. It is a reproduction of a document the viewer scans while the marker shows them where
to read, not text they must read in full. With it, the card fits a full headline and a
120–150 character excerpt above the captions. If accepted: one constant in
`packages/viz/src/templates/receipt-card/quote-pieces.ts`, a matching exception in the
templates contract test, and a line in the brief's design rules.
