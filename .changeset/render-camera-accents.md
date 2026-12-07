---
'@reelsmith/render': minor
---

The camera plays `punch` and `hit` accents: designed curves (a 120 ms sine lead-in for a punch,
an instant peak for a hit, exponential decay, exactly 1 at the end) on output time, so a cut in
the decay does not jump. An accent inside a punch-in or zoom multiplies its scale (stopping at
2) and keeps that move's aim.
