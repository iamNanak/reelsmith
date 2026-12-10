---
'@reelsmith/render': minor
'@reelsmith/mcp': minor
---

B-roll entry sounds join the SFX mix (decision 0014). The plan item's `sound`, else the style's
transition sound, plays at the entry (minus the transition's lead, after any hook delay) mapped
back to source time; `none` silences it. `Renderer.brollSounds` works them out, `ReelEngines`
gains `brollSounds`, and the encoder opens with the plan's SFX followed by these. plan_edit and
render warn with `BROLL_SOUND_STACKED` when a B-roll sound lands within 300 ms of a plan SFX. A
plan without B-roll gets exactly the same SFX as before.
