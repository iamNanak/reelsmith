---
'@reelsmith/viz': minor
'@reelsmith/render': minor
'@reelsmith/mcp': minor
---

receipt-card gains an optional `excerpt` (post and headline): source bold · date grey, the
headline bold, then the excerpt in quotes beside a thin rule. Words the speaker reads over the
card's anchor are matched to the card words (case, punctuation, number separators, small slips
and skips) and get a yellow marker that grows word by word with the speech. Display-list text
items gain optional `highlights` (char ranges, a fractional end grows inside a char), which render
measures on the shaped paragraph. `Motion.spoken` words carry their end time. Page receipts keep
the story's paragraphs (`passages`) and source_broll quotes the sentence that best matches the
spoken line, else the lead.
