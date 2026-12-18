---
'@reelsmith/viz': minor
---

New `source-card` template: a screenshot of a real web page the agent saved, with a slow push onto
the quoted sentence and a marker that sweeps it as it is spoken (a solid underline on dark pages),
panning to each later quote. `quotes[].boxes` place the sentence as 0–1 fractions of the
screenshot; without boxes the card shows the top of the page. Warns `SOURCE_TEXT_SMALL` when a
quoted line stays under half the text minimum even at full zoom, counting the detail render
loses when it decodes a very tall screenshot smaller (`decodedSize`). Boxes must have a width and
height above 0.
`SourceCardSlots`, `SourceCardData` and `FractionBox` are exported from the package index.
