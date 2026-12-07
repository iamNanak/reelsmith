# 0009: Billboard v0 is an engineering stand-in made by an agent

**Status:** accepted on 2026-12-07 by Nanak (Phase 1 lead). This is temporary: it ends when a
human designer's Billboard template replaces the stand-in.

## Context

The Phase 1 exit test is a postable Billboard reel (release name Mural) from a 30 s raw clip in
under 3 minutes. The engine, the golden runner and `pnpm style:check` are ready. The real
template from a motion designer has not arrived, and it blocks the gate rehearsal.

The project rules say agents never write animation for styles: `CLAUDE.md` ("Never write
animation code for styles") and the brief ("The agent decides, the engine draws";
"Never use: AI-written CSS/GSAP motion"). The reason is quality. Hand-designed motion looks
better than generated motion, and the product's value is designer-made styles.

## Decision

As a one-time exception, a Claude agent acting as the designer (`p1-billboard`) builds
`styles/billboard/`. It follows the slot contract in `docs/styles/slot-contract.md` and the look
seen in the brief: one huge glowing lime word behind the speaker's head.

Limits on the exception:

- Every place the stand-in appears says so: the style's README, its slot schema and its commits.
- The agent writes only the exported Lottie and config files. Its generator scripts stay out of
  the repo. No animation code is added to any package.
- It is used for the gate rehearsal and the golden baseline only. **It must not ship in a public
  release.** A designer's template replaces it, and that swap re-runs `pnpm style:check` and the
  golden approve flow.
- The rule in `CLAUDE.md` stays as it is. This is not a precedent for other styles.

## Consequences

- The Phase 1 gate can be rehearsed end to end now.
- The golden baseline will change when the designer's template lands. That is expected: the
  golden runner allows approving after a look change.
- Releasing still waits for the designer's template (owner: Nanak).
