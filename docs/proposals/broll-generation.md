# Proposal: AI-generated B-roll (kept off)

Status: off by the user's decision. Only the port, a fake and the gate flow exist.

## What is built

- Port `BrollGenerator` (`packages/mcp/src/ports/broll-generator.port.ts`): `estimate(request)`
  and `generate(request & { approvedCostUsd })`; a call without an approved cost is refused.
- Fake adapter (costs $0 / $0.05 / $1 for metaphor / still / video), used in real and fake mode.
- Gate flow (`domain/generation-gate.ts`): metaphor → still → video, each shown with its cost
  and approved before the next. The director never picks `generate`; plan_broll lists it as
  "available later", and source_broll answers `off` with the first gate's cost line.

## What a real adapter would need

| Provider      | Key              | Client                              | Model                                                            | Cost (published by the provider)                 |
| ------------- | ---------------- | ----------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------ |
| Google Gemini | `GEMINI_API_KEY` | `google-genai` (Apache-2.0) or REST | `gemini-omni-flash-preview` for video; an image model for stills | per the Gemini price list at call time           |
| kie.ai        | `KIE_API_KEY`    | REST                                | Omni video; image generation                                     | 168 credits per Omni video, 10 credits per image |

Both send the line's words (or the approved metaphor) to a third party, so a real adapter would
need: the user's consent per reel, a spend cap in config, the cost line shown and approved before
each call, the provider's terms for commercial use checked, and a provenance record (provider,
model, prompt, cost, time) beside each file. No keys are read today.
