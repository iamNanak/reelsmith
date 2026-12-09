# Caption presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each style ships named caption presets; the plan picks one (`captions.preset`) plus bounded user tweaks (`captions.tweaks`); the engine draws it deterministically, and old plans/styles render byte-identically.

**Architecture:** The preset axes (`lines`, `treatment`, `highlight`) become fields of the existing `CaptionDesign` (design px) and `CaptionLook` (frame px), so one value carries the whole look through render as today. `captions.json` v2 parses into a `CaptionPresetSet`; render resolves the plan's preset and tweaks into one `CaptionDesign` before anything else runs. Pages, paint and the CanvasKit adapter read the axes from the look.

**Tech Stack:** TypeScript strict, zod (schema), vitest, CanvasKit/Skia (render), pnpm workspaces.

**Spec:** `docs/superpowers/specs/2026-12-09-caption-presets-design.md`

## Global Constraints

- Only a lead edits `packages/schema`, only adding optional fields within v1 (Task 5 needs Nanak's go-ahead).
- `captions.preset` and `captions.tweaks` are `.optional()` with **no default** (planIds must not change).
- Files ≤ 300 lines, functions ≤ 40 lines, named exports only, domain does no I/O, packages import each other by package name.
- Mac/Windows/Linux produce identical frames: fixed curves, no randomness, no time-of-day.
- Limits: `lines.max` 1–2, `lines.chars` 8–28; pop `scale` 1.05–1.20, `ms` 120–300; tweak `sizePx` ≥ `minTextPx` and ≤ 160; plate/pill/upcoming colours opaque `#RRGGBB`; contrast ≥ 4.5 : 1 (style:check only).
- Issue codes: `CAPTION_PRESET_UNKNOWN` (error), `CAPTIONS_INVALID` (error, designer file), `CAPTION_TWEAK_INVALID` (error), `CAPTION_TWEAK_IGNORED` (warning), `CAPTION_KEYWORD_NO_EMPHASIS` (warning).
- `pnpm check` before every commit; `pnpm golden:run --set smoke` after every task that touches render; Mural and billboard-fixture must stay unchanged (SSIM, caption drift, framemd5).
- Commit → fetch → rebase → push per the team rule, on the workstream branch; merge to `main` only via `merge-to-main` after the go-ahead, and wait for main's CI before the next render merge.

## Review Focus

1. **A style with no `presets` (Mural today) or no `captions.json`** must render byte-identically and accept only `default`; covered in Task 3 (`implicit default is byte-identical`) and the golden smoke run.
2. **Popped or plated text at the edge of the safe box on 16:9 / 1:1** must stay inside the frame and not fail `checkRegion`; Task 9 `plate box is clamped to the frame on 16:9` and Task 11 `pop headroom keeps a line-end word inside safeBox`.
3. **A style swap where the new style lacks the preset** must return `CAPTION_PRESET_UNKNOWN` with did-you-mean in the same revise, not crash render; Task 7 `unknown preset after swap reports did-you-mean`.
4. **Pop at 24 / 29.97 / 60 fps** must reach the same peak at the same elapsed share; Task 11 `pop curve has the same shape at 24, 29.97 and 60 fps`.
5. **Reveal must never reflow the line** as words appear; Task 12 `hidden runs keep their final x`.

---

## File Structure

| File                                                                 | Responsibility                                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `packages/render/src/domain/caption-axes.ts` (new)                   | `LineRule`, `Treatment`, `Highlight` types, `DEFAULT_LINE_RULE`, the limits constants                   |
| `packages/render/src/domain/caption-presets.ts` (new)                | Parse `captions.json` v2 into `CaptionPresetSet`; per-preset checks                                     |
| `packages/render/src/domain/caption-axes-parse.ts` (new)             | Parse one preset's `lines` / `treatment` / `highlight` objects (keeps `caption-presets.ts` < 300 lines) |
| `packages/render/src/domain/caption-tweaks.ts` (new)                 | Apply and check `captions.tweaks` on a design                                                           |
| `packages/render/src/domain/caption-pop.ts` (new)                    | The fixed pop curve                                                                                     |
| `packages/render/src/domain/caption-paint.ts`                        | `CaptionDesign`/`CaptionLook` gain the axes; paint gains plates, scale, visible, shadow                 |
| `packages/render/src/domain/caption-pages.ts`                        | `buildCaptionPages(units, fits, rule)`                                                                  |
| `packages/render/src/domain/caption-band.ts`, `caption-placement.ts` | Use `look.lines` instead of `MAX_LINES`                                                                 |
| `packages/render/src/ports/style-source.port.ts`                     | `StyleFiles.captions?: CaptionPresetSet`                                                                |
| `packages/render/src/application/resolve-caption-design.ts` (new)    | Plan + preset set → one `CaptionDesign` + issues                                                        |
| `packages/render/src/adapters/canvaskit-text.adapter.ts`             | Plates, shadow kinds, scaled and hidden runs                                                            |
| `packages/render/src/adapters/canvaskit-caption-draw.ts` (new)       | Plate/pill drawing, split out to keep the adapter < 300 lines                                           |
| `packages/render/src/application/passes/overlay-passes.ts`           | Cache key with pop scale                                                                                |
| `packages/schema/src/domain/caption.ts`                              | `preset`, `tweaks`                                                                                      |
| `packages/edit/src/domain/commands/caption-preset.command.ts` (new)  | `setCaptionPreset`, `setCaptionTweaks`, `clearCaptionTweaks`                                            |
| `packages/mcp/...`                                                   | `StyleInfo.captionPresets`, `list_assets`, revise ops, `captionBox` with captions                       |
| `packages/render/test/fixtures/static-style/presets-fixture/` (new)  | Fixture style: billboard-fixture's template + a v2 `captions.json` with one preset per axis value       |

---

### Task 1: Caption axes on the design and look

**Files:**

- Create: `packages/render/src/domain/caption-axes.ts`
- Modify: `packages/render/src/domain/caption-paint.ts` (`CaptionDesign`, `CaptionLook`, `DEFAULT_CAPTION_DESIGN`, `captionLookFor`)
- Test: `packages/render/src/domain/caption-paint.test.ts`

**Interfaces:**

- Produces:

```ts
export type LineRule =
  | { readonly kind: 'lines'; readonly max: 1 | 2; readonly chars: number }
  | { readonly kind: 'word' };
export type Treatment =
  | { readonly kind: 'none' | 'soft' | 'strong' | 'outline' }
  | {
      readonly kind: 'box';
      readonly shape: 'line' | 'block';
      readonly color: string;
      readonly radiusPx: number;
      readonly padX: number;
      readonly padY: number;
    };
export type Highlight =
  | { readonly kind: 'none' | 'colour' | 'reveal' }
  | { readonly kind: 'box'; readonly color: string }
  | { readonly kind: 'karaoke'; readonly upcomingColor: string }
  | { readonly kind: 'pop'; readonly scale: number; readonly ms: number }
  | { readonly kind: 'keyword'; readonly style: 'colour' }
  | { readonly kind: 'keyword'; readonly style: 'pill'; readonly color: string };
export const DEFAULT_LINE_RULE: LineRule; // { kind: 'lines', max: 2, chars: 18 }
export const CAPTION_LIMITS: {
  lineMax: [1, 2];
  chars: [8, 28];
  popScale: [1.05, 1.2];
  popMs: [120, 300];
  maxSizePx: 160;
};
export function maxLinesOf(rule: LineRule): number; // 'word' → 1
```

- `CaptionDesign` and `CaptionLook` gain `lines: LineRule`, `treatment: Treatment`, `highlight: Highlight` (required). `DEFAULT_CAPTION_DESIGN` gets `DEFAULT_LINE_RULE`, `{kind:'soft'}`, `{kind:'colour'}`. `captionLookFor` scales `radiusPx`, `padX`, `padY` with `scaled(layout, …)`; the rest is copied.

- [ ] **Step 1: Write the failing tests** in `caption-paint.test.ts`:
  - `captionLookFor carries the default axes`: `captionLookFor(layout916)` has `lines` `{kind:'lines',max:2,chars:18}`, `treatment.kind` `'soft'`, `highlight.kind` `'colour'`.
  - `box treatment sizes scale with the canvas`: a design with `treatment {kind:'box',shape:'line',color:'#FFE14D',radiusPx:18,padX:24,padY:6}` on a 16:9 layout gives `radiusPx === scaled(layout,18)` etc.
  - `maxLinesOf`: `word` → 1, `{max:1}` → 1, `{max:2}` → 2.
- [ ] **Step 2:** `pnpm --filter @reelsmith/render exec vitest run src/domain/caption-paint.test.ts`. Expected: FAIL (missing exports).
- [ ] **Step 3:** Implement as above. `caption-look.ts` `toDesign` already spreads `DEFAULT_CAPTION_DESIGN`, so v1 files keep the defaults with no change.
- [ ] **Step 4:** Run the test (PASS), then `pnpm --filter @reelsmith/render test` (all PASS, no snapshot changes).
- [ ] **Step 5: Commit** `feat(render): caption design carries line, treatment and highlight axes`.

### Task 2: Parse captions.json v2 into a preset set

**Files:**

- Create: `packages/render/src/domain/caption-presets.ts`, `packages/render/src/domain/caption-axes-parse.ts`
- Modify: `packages/render/src/domain/caption-look.ts` (export the base-field checks and `toDesign` it needs; `KEYS` gains `defaultPreset`, `presets`)
- Test: `packages/render/src/domain/caption-presets.test.ts`

**Interfaces:**

- Consumes: Task 1 types; `CaptionLookContext`, `parseCaptionLook`.
- Produces:

```ts
export interface CaptionPresetEntry {
  readonly label: string;
  readonly description?: string;
  readonly design: CaptionDesign;
}
export interface CaptionPresetSet {
  readonly defaultId: string;
  readonly presets: ReadonlyMap<string, CaptionPresetEntry>;
}
export const IMPLICIT_PRESET_ID = 'default';
export function implicitPresetSet(design: CaptionDesign): CaptionPresetSet; // one entry 'default', label 'Default'
export function parseCaptionPresets(
  json: unknown,
  ctx: CaptionLookContext,
): Result<CaptionPresetSet, EngineError>;
```

- Rules: parse the base with `parseCaptionLook` (ignoring `defaultPreset`/`presets`); no `presets` → `implicitPresetSet(base)`. Each preset = base merged with its overrides (allowed keys: `label`, `description`, `lines`, `treatment`, `highlight`, `font`, `sizePx`, `lineHeight`, `color`, `highlightColor`, `emphasisColor`, `stroke`, `bottomY`, `uppercase`), re-checked through the same base checks so ranges and fonts are validated per preset. Preset ids match `^[a-z0-9-]{1,40}$`. `padPx` per preset = base pad + stroke width + treatment extra (`strong` +16, `box` + max(padX, padY)). All errors are `CAPTIONS_INVALID` with path `presets.<id>.<field>`.

- [ ] **Step 1: Write the failing tests** (`caption-presets.test.ts`), using Mural's `captions.json` as the base fixture:
  - `a file without presets is one implicit default`: `presets.size === 1`, `defaultId === 'default'`, its design deep-equals `parseCaptionLook(mural)` value.
  - `presets merge over the base`: the spec's `karaoke-box` → `design.textColor === '#111111'`, `design.lines` `{kind:'lines',max:1,chars:18}`, `design.fontFamily` unchanged from base.
  - Errors (each asserts `code === 'CAPTIONS_INVALID'` and the message contains the path): `defaultPreset` not a key (`defaultPreset`); empty `presets` (`presets`); unknown preset key `presets.x.colour`; `lines.chars: 40` (`presets.x.lines.chars`); `lines.max: 3`; pop `scale: 1.3`; pop `ms: 90`; box `color: '#FFE14D80'` ("opaque"); karaoke `upcomingColor: '#6B5A1080'`; `outline` with `stroke.widthPx: 0` (`presets.x.treatment`); line plates where `padY * 2 >= fontPx * lineHeight - fontPx` overlap (`presets.x.treatment.padY`, hint mentions `shape: block`); bad id `Big Pop`.
  - `plate room must fit above bottomY`: a `bottomY` so high that `top - padY < safeBox.y` → error at `presets.x.bottomY`.
- [ ] **Step 2:** Run `pnpm --filter @reelsmith/render exec vitest run src/domain/caption-presets.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `parseCaptionPresets` in `caption-presets.ts` and `parseLineRule`/`parseTreatment`/`parseHighlight(json, path, fail): Result<…, EngineError>` in `caption-axes-parse.ts`. Use `CAPTION_LIMITS` for every range.
- [ ] **Step 4:** Run the test (PASS) and `pnpm --filter @reelsmith/render test`.
- [ ] **Step 5: Commit** `feat(render): parse captions.json presets`.

### Task 3: Style port holds a preset set (end of slice A, byte-identical)

**Files:**

- Modify: `packages/render/src/ports/style-source.port.ts` (`captions?: CaptionPresetSet`), `packages/render/src/adapters/fs-style-source.adapter.ts:42` (call `parseCaptionPresets`), `packages/render/src/application/style-registry.ts` (`StyleSummary.captionPresets`), any in-memory style sources in `packages/render/test`
- Create: `packages/render/src/application/resolve-caption-design.ts`
- Modify: `render-job.ts:107`, `style-caption-band.ts:24` (use the resolver)
- Test: `packages/render/src/application/resolve-caption-design.test.ts`, `style-registry.test.ts`

**Interfaces:**

- Produces:

```ts
export interface CaptionPresetSummary {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly isDefault: boolean;
}
// StyleSummary gains: readonly captionPresets: readonly CaptionPresetSummary[]  (implicit default when no captions.json)
// Task 7 widens the third parameter to the plan's { preset, tweaks } and adds issues to the result.
export function resolveCaptionDesign(
  set: CaptionPresetSet | undefined,
  fallback: CaptionDesign,
  choice: { readonly preset?: string },
): CaptionDesign;
// unknown preset → the set's default design (render never throws here; validation reports it, Task 7)
```

- [ ] **Step 1: Failing tests:** `resolveCaptionDesign(undefined, DEFAULT_CAPTION_DESIGN, {})` returns `DEFAULT_CAPTION_DESIGN`; with a set and `{preset:'karaoke-box'}` returns that entry's design; with `{preset:'nope'}` returns the default entry's design. `summary` of Mural lists `[{id:'default', label:'Default', isDefault:true}]`; a style without `captions.json` lists the same.
- [ ] **Step 2:** Run the two test files. Expected: FAIL.
- [ ] **Step 3:** Implement; `render-job.ts` `prepare` becomes `resolveCaptionDesign(style.value.captions, deps.captionDesign, {})` (the plan's choice is wired in Task 7).
- [ ] **Step 4:** `pnpm --filter @reelsmith/render test`, `pnpm check`, then `pnpm golden:run --set smoke`. Expected: all pass, Mural and billboard-fixture framemd5 unchanged.
- [ ] **Step 5: Commit** `refactor(render): styles hold a caption preset set`. This closes slice A; merge per Global Constraints.

### Task 4: Line rule through pages, band and placement (slice B)

**Files:**

- Modify: `packages/render/src/domain/caption-pages.ts` (`buildCaptionPages(units, fits, rule)`; drop exported `MAX_LINES`), `caption-band.ts` (`maxLinesOf(look.lines)` lines), `caption-placement.ts` (`blockHeight` uses `maxLinesOf(look.lines)`), `caption-look.ts:95` (room check uses the preset's lines), `render-setup.ts:140` (pass `look.lines`)
- Create: `packages/render/test/fixtures/static-style/presets-fixture/` (copy `billboard-fixture`'s `template.json` and `slots.schema.json`; add `captions.json` v2 with presets `two-lines` (default), `one-line` `{max:1,chars:18}`, `word` `"word"`; font from billboard-fixture or the bundled default)
- Modify: `tests/golden/harness/recipe.ts` (optional recipe field `captionPreset` → `plan.captions.preset`; until Task 5 lands, the harness ignores it), add `tests/golden/recipes/talking-head-01.presets-fixture.recipe.json`
- Test: `caption-pages.test.ts`, `caption-band.test.ts`, `caption-placement.test.ts`

**Interfaces:**

- Consumes: `LineRule`, `DEFAULT_LINE_RULE`, `maxLinesOf` (Task 1).
- Produces: `buildCaptionPages(units: readonly CaptionUnit[], fits?: LineFits, rule?: LineRule): CaptionPage[]` (defaults `ANY_WIDTH`, `DEFAULT_LINE_RULE`).

- [ ] **Step 1: Failing tests:**
  - `word rule puts one unit per page`: 5 units → 5 pages, each `lines` `[[unit]]`, `startMs`/`endMs` equal the unit's `startMs`/`highlightEndMs`.
  - `one-line rule never makes a second line`: units totalling 30 graphemes → every page has `lines.length === 1`.
  - `chars caps the line`: rule `{max:2,chars:8}` with `"hello world"` → two lines.
  - `pause and sentence breaks still end a page in every rule` (400 ms gap; trailing `.`).
  - `default rule matches today`: the existing tests pass unchanged with the rule omitted.
  - `band for a one-line look is shorter than for two lines`: `captionBandFor(...).height` for `max:1` < for `max:2`.
  - `keepCaptionsOffFace uses the preset's line count`.
- [ ] **Step 2:** Run the three test files. Expected: FAIL.
- [ ] **Step 3:** Implement. `placeUnit` reads `rule.kind === 'word'` → always a new page; otherwise `rule.chars` replaces `MAX_LINE_GRAPHEMES` and `rule.max` replaces `MAX_LINES`.
- [ ] **Step 4:** `pnpm --filter @reelsmith/render test`, `pnpm check`, `pnpm style:check`, `pnpm golden:run --set smoke` (Mural/billboard unchanged; record presets-fixture stills).
- [ ] **Step 5: Commit** `feat(render): caption line rule (word, one line, two lines)`.

### Task 5: Schema fields and decision 0011 (lead only)

**Files:**

- Modify: `packages/schema/src/domain/caption.ts`
- Create: `docs/decisions/0011-caption-presets.md` (context, decision table from the spec, why no defaults, why "preset" not "look")
- Test: `packages/schema/src/domain/caption.test.ts`

**Interfaces:**

- Produces:

```ts
export const CaptionTweaksSchema = z.strictObject({
  lines: z
    .union([
      z.literal('word'),
      z.strictObject({
        max: z.union([z.literal(1), z.literal(2)]),
        chars: z.number().int().min(8).max(28),
      }),
    ])
    .optional(),
  sizePx: z.number().int().min(1).max(160).optional(), // minTextPx is canvas-dependent: checked in render (Task 6)
  bottomY: z.number().int().min(0).optional(),
  uppercase: z.boolean().optional(),
  pop: z
    .strictObject({
      scale: z.number().min(1.05).max(1.2).optional(),
      ms: z.number().int().min(120).max(300).optional(),
    })
    .optional(),
});
// CaptionsSchema gains: preset: IdSchema.optional(), tweaks: CaptionTweaksSchema.optional()
export type CaptionTweaks = z.infer<typeof CaptionTweaksSchema>;
```

- [ ] **Step 1: Failing tests:** an existing plan without the fields parses to an object with no `preset`/`tweaks` keys, and its `planId` (existing helper) equals the value recorded before the change; `{preset:'word-pop', tweaks:{pop:{scale:1.2}}}` parses; `pop.scale: 1.5`, `lines.chars: 40`, `preset: 'Big Pop'`, an unknown tweak key each fail with a path under `captions`.
- [ ] **Step 2:** `pnpm --filter @reelsmith/schema exec vitest run src/domain/caption.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement; export from the package index; `pnpm changeset` (minor for schema).
- [ ] **Step 4:** `pnpm check` (all packages type-check against the new optional fields).
- [ ] **Step 5: Commit** `feat(schema): optional captions.preset and captions.tweaks (0011)`, after Nanak's OK.

### Task 6: Apply and check tweaks

**Files:**

- Create: `packages/render/src/domain/caption-tweaks.ts`
- Test: `packages/render/src/domain/caption-tweaks.test.ts`

**Interfaces:**

- Consumes: `CaptionTweaks` (Task 5), `CaptionDesign`, `CAPTION_LIMITS`, `minTextPx`, `safeBox` from `geometry.ts`.
- Produces: `applyCaptionTweaks(design: CaptionDesign, tweaks: CaptionTweaks | undefined, ctx: { readonly designSize: Size }): { readonly design: CaptionDesign; readonly issues: readonly PlanIssue[] }`.
- Rules: `sizePx < minTextPx(designSize)` or lines no longer fitting above `bottomY` inside the safe box → `CAPTION_TWEAK_INVALID` (error, path `captions.tweaks.<field>`, message names the range), design unchanged for that field. `pop` on a non-pop highlight → `CAPTION_TWEAK_IGNORED` (warning). `bottomY` converts to `bottomInsetPx` as `toDesign` does.

- [ ] **Step 1: Failing tests:** `undefined tweaks return the design unchanged and no issues`; `lines tweak replaces the rule`; `sizePx 110 is applied`; `sizePx below minTextPx is CAPTION_TWEAK_INVALID at captions.tweaks.sizePx`; `sizePx 160 with two lines that no longer fit is CAPTION_TWEAK_INVALID`; `pop on a karaoke preset is CAPTION_TWEAK_IGNORED and changes nothing`; `pop scale 1.2 on a pop preset is applied, ms kept when absent`; `bottomY 1400 moves bottomInsetPx`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement (one helper per field, each ≤ 40 lines). **Step 4:** Run (PASS). **Step 5: Commit** `feat(render): apply and check caption tweaks`.

### Task 7: Validate presets and wire the choice through render and viz bands

**Files:**

- Modify: `packages/render/src/application/validate-style-slots.ts` (new `captionIssues(plan, style)` before the slot-shape early return; results concatenated with every return path), `resolve-caption-design.ts` (take `{preset, tweaks}` and `designSize`; return `{design, issues}`), `render-job.ts` `prepare` (pass `req.plan.captions`), `style-caption-band.ts` (`StyleCaptionBand = (styleId, canvas, captions?: Pick<Captions,'preset'|'tweaks'>) => Promise<Rect | undefined>`)
- Modify: `packages/mcp/src/ports/catalog.port.ts:113` (`captionBox(styleId, canvas, captions?)`), `packages/mcp/src/adapters/viz-visual-catalog.adapter.ts`, `packages/mcp/src/application/plan-edit.ts:154` (pass `plan.captions`), `packages/render/src/application/split-setup.ts` and viz `safe-area.ts` callers that build the band (pass the resolved design)
- Test: `packages/render/test/validate-style-slots.test.ts` (or the existing test file for it), `resolve-caption-design.test.ts`, `packages/mcp/test/contract/phase2-ports.contract.ts`

**Interfaces:**

- Consumes: Tasks 3, 5, 6.
- Produces: `resolveCaptionDesign(set, fallback, choice: Pick<Captions,'preset'|'tweaks'>, ctx: { designSize: Size }): { design: CaptionDesign; issues: PlanIssue[] }`. Unknown preset → `CAPTION_PRESET_UNKNOWN` at `captions.preset`, hint `Did you mean \`x\`?`via`closestKey`else`Presets: a, b, c.`; design = default. Keyword highlight with `plan.captions.emphasis.length === 0`→`CAPTION_KEYWORD_NO_EMPHASIS`(warning).`captions.enabled === false` → no caption issues.

- [ ] **Step 1: Failing tests:**
  - `unknown preset after swap reports did-you-mean`: style presets `word-pop`, plan preset `word-pops` → one error, hint contains `` `word-pop` ``.
  - `preset on a style with only the implicit default` → error listing `default`.
  - `caption issues are reported even when slots are wrong` (both issue kinds returned).
  - `keyword preset without emphasis warns`.
  - `disabled captions skip preset checks`.
  - `captionBox uses the preset's band`: one-line preset band height < default band height (contract test).
  - `captionBox falls back to the default band for an unknown preset` (no throw).
  - `tweaks are re-checked after a style swap`: a `sizePx` tweak valid on style A is `CAPTION_TWEAK_INVALID` on a style whose design canvas makes it too small.
  - `face avoidance still moves captions after a bottomY tweak` (render-scene level: `keepCaptionsOffFace` runs on the tweaked look).
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** `pnpm check`, `pnpm golden:run --set smoke` (unchanged). **Step 5: Commit** `feat(render): validate caption presets and use them for the caption band`.

### Task 8: Agent side: list_assets and edit commands (end of slice C)

**Files:**

- Modify: `packages/mcp/src/ports/catalog.port.ts` (`StyleInfo.captionPresets: readonly CaptionPresetSummary[]`), the adapter that maps `StyleSummary` → `StyleInfo`, `packages/mcp/src/adapters/tools/list-assets.tool.ts` (line per style: `caption presets: classic (default) — Two lines…, karaoke-box — …`)
- Create: `packages/edit/src/domain/commands/caption-preset.command.ts`; export from the edit index
- Modify: `packages/mcp/src/domain/revise-commands.ts` (ops), `packages/mcp/src/adapters/tools/revise.tool.ts:12` (description line)
- Test: `caption-preset.command.test.ts`, `revise-commands.test.ts`, `list-assets.tool.test.ts`

**Interfaces:**

- Produces (pattern of `setCaptionsEnabled`, key `'captions'`):

```ts
export function setCaptionPreset(plan: EditPlan, options: { readonly preset: string }): EditResult; // description `Caption preset → ${preset}`
export function setCaptionTweaks(
  plan: EditPlan,
  options: { readonly tweaks: CaptionTweaks },
): EditResult; // merges over existing tweaks
export function clearCaptionTweaks(plan: EditPlan): EditResult; // removes the key (not {}), so planId returns to the untweaked value
```

- Revise ops: `set_caption_preset { preset }`, `set_caption_tweaks { tweaks }`, `clear_caption_tweaks {}`.

- [ ] **Step 1: Failing tests:** each command changes only `captions`; `undo` after `setCaptionPreset` restores the previous preset (existing undo harness); `clearCaptionTweaks` output has no `tweaks` key; revise op parse rejects `preset: 'Big Pop'`; `list_assets` text contains `caption presets:` and `(default)`.
- [ ] **Step 2–4:** Run (FAIL) → implement → `pnpm check` (PASS). Follow the `add-command` and `add-mcp-tool` skills.
- [ ] **Step 5: Commit** `feat(edit,mcp): pick and tweak caption presets`. Slice C ends; end-to-end check: `list_assets` → plan with `captions.preset: 'one-line'` on presets-fixture → `plan_edit` → `render` → `look`.

### Task 9: Treatments: none, soft, strong, outline, box (slice D)

**Files:**

- Modify: `caption-paint.ts` (`CaptionPaint` gains `shadow: 'none' | 'soft' | 'strong'` and `plates: readonly Plate[]`; stroke omitted for `box`; box clamped to the frame)
- Modify: `render-setup.ts` `layoutCaptions` (`maxWidth = safeBox.width - 2 * padX` for box)
- Create: `packages/render/src/adapters/canvaskit-caption-draw.ts`
- Modify: `canvaskit-text.adapter.ts` (`RunStyle.shadow` becomes the kind; `STRONG_SHADOW = { color: (0,0,0,0.9), offset: [0,6], blurRadius: 18 }`; draw plates first)
- Test: `caption-paint.test.ts`, `packages/render/test/render-captions-presets.test.ts` (pixel probes on a rendered frame)

**Interfaces:**

- Produces: `interface Plate { readonly rect: Rect; readonly radiusPx: number; readonly color: string }`; `drawPlates(stage: CkStage, canvas: Canvas, plates: readonly Plate[]): void`.
- Plate geometry: line shape → one plate per line, `x = min(run.x) - padX`, `width = lineWidth + 2·padX`, `y = lineTop - padY`, `height = round(fontPx·lineHeight) + 2·padY`; block shape → one plate around all lines (`width` = widest line). Plate height never depends on the glyphs.

- [ ] **Step 1: Failing tests:** `soft keeps today's paint` (Mural look deep-equals the pre-change snapshot); `strong widens the box by the strong pad`; `outline has stroke and shadow none`; `box draws no stroke`; `line plates, one per line, equal heights for Latin and Devanagari lines`; `block plate covers every line`; `plate box is clamped to the frame on 16:9`; render test: centre pixel of a plate equals `#FFE14D` ± 2.
- [ ] **Step 2–4:** FAIL → implement → `pnpm --filter @reelsmith/render test`, `pnpm check`, `pnpm golden:run --set smoke` (Mural/billboard unchanged; presets-fixture stills per treatment reviewed by eye).
- [ ] **Step 5: Commit** `feat(render): caption treatments (none, soft, strong, outline, box)`.

### Task 10: Highlights: none, colour, box, karaoke, keyword (slice E)

**Files:**

- Modify: `caption-paint.ts` (`colorFor` by `look.highlight.kind`; pills added to `plates` after line plates)
- Test: `caption-paint.test.ts`, `render-captions-presets.test.ts`

**Interfaces:**

- Consumes: `captionPaintFor(layout, highlight, look)` unchanged signature.
- Colour rules per spec "Highlight behaviour"; karaoke/reveal index = position in `page.lines.flat()` (compute from `layout.lines` pieces, by unit identity). Emphasis words: `emphasisColor ?? highlightColor` in every mode; keyword lights emphasis units with `highlightColor` (+ pill) on every frame.

- [ ] **Step 1: Failing tests:** `none leaves the spoken word in text colour`; `box puts one pill behind the spoken unit` (pill rect = run rect + padX/padY); `karaoke: before → color, spoken → highlightColor, after → upcomingColor`; `karaoke on a one-unit page has no upcoming colour`; `karaoke restarts each page`; `keyword lights emphasis words with no spoken unit`; `keyword pill on a split word gives one pill per piece`; `captionEvents are identical across presets` (same units → same `captionEvents(units, rate)` for colour, karaoke, keyword).
- [ ] **Step 2–4:** FAIL → implement → render tests, `pnpm check`, golden smoke.
- [ ] **Step 5: Commit** `feat(render): caption highlights (none, colour, box, karaoke, keyword)`.

### Task 11: Pop (slice F, part 1)

**Files:**

- Create: `packages/render/src/domain/caption-pop.ts`
- Modify: `caption-frame.ts` (export `shownAtMs(rate, ms)`), `caption-paint.ts` (`captionPaintFor(layout, highlight, look, options: { popScale?: number; atMs?: number } = {})`, `popScale` defaults to 1; run `scale`; popped run moved last), `render-setup.ts` (`maxWidth = safeBox.width / pop.scale` for pop presets), `overlay-passes.ts` (`CaptionPassInput.rate: FrameRate`; cache key `page|unit|scaleKey` with `scaleKey = Math.round(scale * 1000)`), `frame-passes.ts:125` (pass the rate), `canvaskit-text.adapter.ts` (save → translate to run centre → scale → translate back → draw → restore)
- Test: `caption-pop.test.ts`, `caption-paint.test.ts`, `overlay-passes` test

**Interfaces:**

- Produces: `popScaleAt(peak: number, elapsedMs: number, durationMs: number): number`

```ts
// p = elapsed / duration; outside [0,1) → 1
// p < 0.35: 1 + (peak - 1) * easeOutCubic(p / 0.35)
// else:     1 + (peak - 1) * (1 - easeInOutQuad((p - 0.35) / 0.65))
```

- In `CaptionPass`: `elapsed = ctx.atMs - shownAtMs(rate, unit.startMs)`, `duration = min(pop.ms, unit.highlightEndMs - unit.startMs)`.

- [ ] **Step 1: Failing tests:** `peaks at 35 %` (`popScaleAt(1.15, 63, 180) ≈ 1.15` within 0.002); `returns to 1 at the end and after`; `starts at 1`; `pop curve has the same shape at 24, 29.97 and 60 fps` (sample at each rate's frame starts from `shownAtMs`; max sampled scale within 0.03 of peak, last in-window sample < first post-peak sample); `a 120 ms unit gets a 120 ms pop`; `pop headroom keeps a line-end word inside safeBox`; `popped run is drawn last`; `CaptionPass repaints only inside the pop window` (count `paintCaption` calls over a 1 s static page: ≤ frames in window + 2).
- [ ] **Step 2–4:** FAIL → implement → tests, `pnpm check`, golden smoke.
- [ ] **Step 5: Commit** `feat(render): pop caption highlight`.

### Task 12: Reveal and speed check (slice F, part 2)

**Files:**

- Modify: `caption-paint.ts` (run `visible: boolean`; uses Task 11's `options.atMs`; for `reveal`, a unit is visible when `unit.startMs <= atMs`, so the page's first frame shows unit 0 and a gap between words keeps the words already said), `overlay-passes.ts` (pass `ctx.atMs`; cache key adds the visible count), `canvaskit-text.adapter.ts` (skip hidden runs; plates still drawn full size)
- Test: `caption-paint.test.ts`

- [ ] **Step 1: Failing tests:** `reveal hides units after the spoken one`; `hidden runs keep their final x` (x equal to the `colour` preset's paint for the same layout); `plates are full size from the first unit`; `between words the words already said stay visible` (highlight `undefined`, `atMs` in a gap); `reveal on a one-unit page shows it on the first frame`; `reveal uses replaced text at the original time`.
- [ ] **Step 2–4:** FAIL → implement → tests, `pnpm check`.
- [ ] **Step 4b: Speed check:** `pnpm golden:run --set smoke` before (on `main`) and after, with presets-fixture on `word-pop`; render time within 5 % for Mural/billboard; record numbers in the commit message.
- [ ] **Step 5: Commit** `feat(render): reveal caption highlight`.

### Task 13: Mural stand-in presets, guide and docs (slice G)

**Files:**

- Modify: `styles/mural/captions.json` (add `defaultPreset: "classic"` and presets `classic` (no overrides: today's look), `karaoke-box`, `word-pop`, `reveal` (`treatment: outline`), `keyword` (`lines {max:1,chars:22}`, `highlight {kind:'keyword', style:'pill', color:'#FFE14D'}`, `highlightColor: '#111111'` so lit words are dark on the yellow pill)), `styles/mural/README.md` (stand-in note, like decision 0009), `styles/mural/GUIDE.md` (when to pick each preset; tweaks only when the user asks)
- Modify: `docs/styles/slot-contract.md` ("Caption look": v2 format, limits, the word-split known limitation), `styles/README.md`, `docs/progress.md`
- Test: `pnpm style:check` (contrast ≥ 4.5 : 1 for every plate/pill pair) and a style-check unit test that `#FFE14D` on `#FFE14D` fails.

- [ ] **Step 1:** Add the contrast check to `tests/smoke/style-check.ts` with its failing test (`text equal to plate colour fails style:check`); run, FAIL; implement (WCAG relative luminance); PASS.
- [ ] **Step 2:** Edit the Mural files; `classic` must keep Mural's golden framemd5 unchanged.
- [ ] **Step 3:** `pnpm check`, `pnpm style:check`, `pnpm golden:run --set smoke` (Mural unchanged with no preset; render Mural once per preset and attach stills for review).
- [ ] **Step 4:** Update the docs and `docs/progress.md`.
- [ ] **Step 5: Commit** `feat(styles): Mural stand-in caption presets; docs`.
