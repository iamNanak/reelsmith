# Source: OYsun/AE-Element

- Upstream: https://github.com/OYsun/AE-Element/tree/master/PRERENDER/BOOM
- Commit: `780295e6a2ba7d5a5e1cdf931a5ae4ad56b97bfe` (`master`, 2017-02-14)
- Licence: MIT, `LICENSE` here is a verbatim copy of https://github.com/OYsun/AE-Element/blob/master/LICENSE
  (README also says "LICENSE: MIT"; the repo ships the AE source files in `AE-SRC/`)
- Downloaded: 2026-12-08. Untrusted data; nothing executed.

`BOOM03/04/05/08.json`: shape bursts (rays, rings, dots), 1920 × 1080, 24 fps, 48 frames.
Each fill colour is driven by an AE expression of the form
`thisComp.layer('COLOR CONTROL').effect('Color Control N')('Color')`. Skottie does not evaluate
AE expressions unless an expression manager is wired in, so a designer must bake these into
static fills (and name them `color:<name>`) before use.
