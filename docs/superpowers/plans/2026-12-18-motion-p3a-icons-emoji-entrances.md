# Motion Phase 3A: icons, more emoji, shared glyph slot, named entrances — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents can put a Lucide icon or a Noto emoji into a visual (`glyph: "icon:rocket"` / `"emoji:🔥"`), find icons with a `find_icon` MCP tool, pick from ~120 emoji instead of 38, and choose a named entrance per visual (`data.entrance`) on every template.

**Architecture:** Icons are bundled vector data (the `lucide` npm package for shapes, a generated tag index from `lucide-static` at the same version for search) turned into display-list `path` items by pure viz code, so render needs no change to draw them. Emoji glyphs are `image` items with ref `emoji:<code>`; render's file image source learns to resolve that ref from the emoji pack folder. `data.entrance` is accepted centrally in `defineTemplate` (split off before the template's strict slot schema), so all 27 templates take it without 27 schema edits.

**Tech Stack:** TypeScript strict, zod 4, vitest, `lucide` (ISC), MCP SDK.

**Spec:** `~/reelsmith-paused/plans/motion-master-plan.md` Phase 3 (#12, #18, #19; #11 and #21 are Phase 3B). Orchestration rules: `~/reelsmith-paused/ORCHESTRATION-HANDOFF.md`.

## Global Constraints

- Never edit `packages/schema` or `docs/progress.md`. No `pnpm check`, golden or e2e runs during this phase (one run at the end by the master). Targeted `pnpm --filter <pkg> exec vitest run <file>` in each TDD loop is fine; the lefthook pre-commit hook runs on commit.
- **Absent = today:** a visual without `glyph` / `entrance` draws byte-identically. Never regenerate `packages/viz/test/proof/absent-snapshot.json`.
- New dependency: `lucide` pinned **exact** `1.94.0` (latest on npm 2026-12-18, ISC; verify again per `dependency-check`), in `packages/viz` `dependencies`. Commit message records `lucide 1.94.0 (ISC)` and that the tag index comes from `lucide-static 1.94.0 (ISC)`. Lucide's LICENSE text goes beside the tag index.
- Emoji files: Noto Emoji at the already pinned commit `e20cbc2bbec1926686be9f9bee7d1d2cfa1fea0e` (Apache-2.0), sha256 + byte size per file, same `emoji:noto` pack id.
- Code standards: functions ≤ 40 lines, files ≤ 300 lines, named exports only, domain pure (no `node:` imports), packages import each other by name.
- Shared files: keep edits small. `styles/mural/GUIDE.md` must stay ≤ 33 500 bytes (now 33 479): trim before adding. `skills/reelsmith-visuals/SKILL.md`, `packages/viz/README.md`, `list-assets.tool.ts`: a few lines each.
- Glyph grammar (exact): `icon:<lucide-kebab-name>` or `emoji:<emoji character(s) or code point hex>` (e.g. `emoji:🔥`, `emoji:1f525`). Nothing else.
- Overshoot stays only in named `pop`/`bounce` (user decision).

## Review Focus

1. **Emoji pack already installed before this change:** a user who installed the 38-file pack must not crash; a new emoji glyph whose file is missing shows nothing and render warns with the `install_assets { "ids": ["emoji:noto"] }` hint (Task 5 test).
2. **Icon names agents guess wrong** (`icon:Rocket`, `icon:rocket-ship`, `icon:money`): validation errors with up to 3 closest real names and a pointer to `find_icon` (Task 3 test).
3. **`find_icon` with Hinglish or multi-word queries** (`"paisa"`, `"time is money"`): answers from emoji-table synonyms and per-word scoring, never an empty reply without a next step (Task 4 tests).
4. **`entrance` on a split visual** (hard cut, entrance never plays): a warning, not silence (Task 6 test). **Unknown entrance names** (`"zoom"`): SLOT_INVALID at `data.entrance` listing the nine names.
5. **Icon geometry at odd sizes**: arcs (`A`/`a`), relative commands, `H`/`V`, circles with `fill`, rect `rx`; a scaled icon must land inside its box with stroke width scaled (Task 2 tests).

---

## File Structure

| File                                                                                          | Responsibility                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/viz/scripts/lucide-tags.mjs` (new)                                                  | Fetch `lucide-static@1.94.0/tags.json`, check its sha256, write the compact index. Run by hand, not in CI.                                                                                                                                                           |
| `packages/viz/src/domain/icons/lucide-tags.json` (new, generated)                             | `{ "<name>": ["tag", ...] }` compact, one line. Add to `.prettierignore`.                                                                                                                                                                                            |
| `packages/viz/src/domain/icons/LICENSE-lucide.txt` (new)                                      | Lucide's ISC licence text.                                                                                                                                                                                                                                           |
| `packages/viz/src/domain/icons/lucide-icons.ts` (new)                                         | Name ↔ shape lookup over `lucide`'s `icons` export; `iconNames`, `hasIcon`, `iconTags`.                                                                                                                                                                              |
| `packages/viz/src/domain/icons/icon-path.ts` (new)                                            | IconNode (24×24 SVG elements) → absolute path `d` placed in a box; `iconItems`.                                                                                                                                                                                      |
| `packages/viz/src/domain/icons/find-icons.ts` (new)                                           | Query → ranked icon names + emoji suggestions.                                                                                                                                                                                                                       |
| `packages/viz/src/domain/glyph.ts` (new)                                                      | `glyphSlot`, `parseGlyph`, `glyphItems` (icon → paths, emoji → image).                                                                                                                                                                                               |
| `packages/viz/src/domain/emoji-keywords.ts`, `emoji-assets.ts`                                | Table and pack 38 → ~120 rows (Task 1). If `emoji-keywords.ts` passes 300 lines, move rows into `emoji-rows.ts` / `emoji-rows-objects.ts`.                                                                                                                           |
| `packages/viz/src/domain/slots.ts`                                                            | `entranceSlot` export.                                                                                                                                                                                                                                               |
| `packages/viz/src/domain/template.ts`                                                         | Central `entrance` split-off in `defineTemplate`.                                                                                                                                                                                                                    |
| `packages/viz/src/application/validate-visual.ts`                                             | `ENTRANCE_ON_SPLIT` warning.                                                                                                                                                                                                                                         |
| `packages/viz/src/templates/key-word/*`                                                       | Optional `glyph` above the word (first template using the slot).                                                                                                                                                                                                     |
| `packages/render/src/adapters/fs-image-source.adapter.ts`, `src/create-renderer.ts`           | Resolve `emoji:<code>` refs from the emoji folder.                                                                                                                                                                                                                   |
| `packages/mcp/src/adapters/tools/find-icon.tool.ts` (new), `server.ts`, `list-assets.tool.ts` | The tool; glyph + entrance lines in `list_assets`.                                                                                                                                                                                                                   |
| Docs                                                                                          | `packages/viz/README.md`, `packages/mcp/README.md`, `docs/decisions/0003-package-apis.md`, `styles/mural/GUIDE.md`, `skills/reelsmith-visuals/SKILL.md`, `.claude/skills/add-visual-template/SKILL.md` (one line: use `glyphSlot`, `entrance` is free), a changeset. |

---

### Task 1: Emoji table and pack 38 → ~120

**Files:**

- Modify: `packages/viz/src/domain/emoji-keywords.ts`, `packages/viz/src/domain/emoji-assets.ts` (split rows/files into sibling files if either passes 300 lines)
- Test: `packages/viz/src/domain/emoji-moments.test.ts` (existing `packEmojis() == tableEmojis()` keeps them in step), new `packages/viz/src/domain/emoji-keywords.test.ts`

**Interfaces:**

- Produces: `EmojiRow.words` may be empty (a glyph-only row: in the pack, never auto-popped). New helper `glyphOnly(emoji, name): EmojiRow`. `packEmojis()` / `tableEmojis()` unchanged signatures, ~120 codes.

- [ ] **Step 1: Write the failing tests** in `emoji-keywords.test.ts`:
  - `table has 115–125 emojis`: `expect(tableEmojis().length).toBeGreaterThanOrEqual(115)` and `≤ 125`.
  - `no word belongs to two rows`: flatten `words`, `new Set(all).size === all.length`.
  - `no glue words`: none of `the a an is it to of and or but in on at for with this that time work good thing make get go do` appears in any row.
  - `every pack file is pinned`: each `emojiAssetManifest().entries[0].files[i]` has a 64-hex `sha256`, `size > 0`, url containing the pinned commit.
  - `glyph-only rows never pop`: for a row with `words.length === 0`, `pickEmojiPops` over a transcript of its `name` words returns no pop with that emoji.
- [ ] **Step 2: Run** `pnpm --filter @reelsmith/viz exec vitest run src/domain/emoji-keywords.test.ts` → FAIL (38 emojis).
- [ ] **Step 3: Add ~82 rows.** Candidates (code points; drop any whose PNG 404s at the pinned commit, keep the total 115–125): objects/topics `1f4bb 1f4f7 1f3e0 1f697 2708 2615 1f4da 1f4dd 1f4c9 1f4ca 1f4c5 1f512 1f511 1f6d2 1f381 1f4e6 1f4e7 1f4de 1f50d 1f5fa 1f3e2 1f3eb 1f3e5 1f48a 1f34e 1f355 1f354 1f3b5 1f3ae 26bd 1f3cf 1f3c3 1f4b3 1f3e6 1f48e 1f451 2b50 2728 1f308 2600 1f319 1f327 2744 1f30a 1f333 1f331 1f436 1f431 1f4fa 1f3a4 1f3a7 1f50b 1f50c 1f4a7 1f9fe 1f4b5 23f3 1f4ac 2753 2757 1f6d1 1f6a7 1f4a5 1f4a3 1f9e9 1f527 2699 1f514 1f4e2 1f4cc 1f3c1 1f6a8 1f9d8 1f37f`; faces/hands `1f600 1f642 1f609 1f644 1f62e 1f622 1f971 1f912 1f972 1f480 1f44d 1f44e 1f44f 1f44b 270c 1f91e 1f449`. Words: English plus common Hinglish where natural (e.g. car `car gaadi gaadiyan`, house `house home ghar`, food rows `khana`), lowercase, no punctuation; a row with no specific, non-glue trigger word becomes `glyphOnly`. Fetch each PNG once (scratch script outside the repo: `curl` the `BASE` URL, `shasum -a 256`, `wc -c`) and add `[code, sha256, size]` to `FILES`, sorted by code.
- [ ] **Step 4: Run** the new test file and `src/domain/emoji-moments.test.ts` → PASS. Also run `pnpm --filter @reelsmith/mcp exec vitest run test/unit -t emoji` (any mcp test listing pack emojis, e.g. `EMOJI_UNKNOWN` hints) and update expectations that print the full list.
- [ ] **Step 5: Commit** `feat(viz): emoji table and Noto pack grow from 38 to N emoji` (body: Noto commit, Apache-2.0, why glyph-only rows exist).

### Task 2: Lucide icon data and icon geometry

**Files:**

- Create: `packages/viz/scripts/lucide-tags.mjs`, `packages/viz/src/domain/icons/lucide-tags.json`, `packages/viz/src/domain/icons/LICENSE-lucide.txt`, `packages/viz/src/domain/icons/lucide-icons.ts`, `packages/viz/src/domain/icons/icon-path.ts`
- Modify: `packages/viz/package.json` (`"lucide": "1.94.0"`), `.prettierignore` (the JSON), `pnpm-lock.yaml`
- Test: `packages/viz/src/domain/icons/lucide-icons.test.ts`, `packages/viz/src/domain/icons/icon-path.test.ts`

**Interfaces:**

- Produces (`lucide-icons.ts`):
  - `iconNames(): readonly string[]` — kebab names that have both a shape and tags, sorted.
  - `hasIcon(name: string): boolean`
  - `iconTags(name: string): readonly string[]` (empty for unknown)
  - `iconNode(name: string): IconNode | undefined` where `type IconNode = readonly (readonly [tag: string, attrs: Readonly<Record<string, string>>])[]`.
  - Kebab → lucide key: split on `-`, capitalise each part (`a-arrow-down` → `AArrowDown`, `dice-1` → `Dice1`); import `icons` from `lucide`.
- Produces (`icon-path.ts`):
  - `iconItems(name: string, place: { box: Box; color: DisplayColor; opacity?: number }): DisplayPath[]` — one `path` item per element, scaled uniformly from the 24×24 viewBox to fit `box` (centred, `s = min(w, h) / 24`), stroke `{ color, widthPx: 2 * s, cap: 'round' }`, `fill` set only for elements with `fill="currentColor"`. `[]` for an unknown name.
  - `nodePath(tag, attrs): string` — element → absolute SVG path data in 24-space: `circle`/`ellipse` as two `A` arcs, `rect` (with `rx`/`ry`) as `M/H/A/V…Z`, `line` → `M L`, `polyline` → `M L…`, `path` → its `d`.
  - `placePath(d: string, s: number, dx: number, dy: number): string` — parse every SVG command (absolute and relative, `MmLlHhVvCcSsQqTtAaZz`, implicit repeats, numbers like `.5`, `-.09`, `1e-3`) and write it absolute and scaled: points `x*s+dx`, arc radii `*s`, rotation and flags unchanged. Output numbers rounded to 2 decimals.

- [ ] **Step 1: dependency-check.** Web-search `lucide` npm latest version and licence; if newer than 1.94.0 use it everywhere in this plan (and `lucide-static` at the same version). `pnpm --filter @reelsmith/viz add lucide@<exact>`.
- [ ] **Step 2: Write `scripts/lucide-tags.mjs`**: constants `VERSION` and `SHA256` (sha of `https://unpkg.com/lucide-static@<VERSION>/tags.json`, computed once and written in); fetch, verify sha (exit 1 on mismatch), `JSON.stringify(sorted)` with no spaces to `src/domain/icons/lucide-tags.json`. Run it; add the JSON path to `.prettierignore`; copy Lucide's `LICENSE` from `node_modules/lucide/LICENSE` to `LICENSE-lucide.txt`.
- [ ] **Step 3: Write failing tests.**
  - `lucide-icons.test.ts`: `iconNames().length > 1500`; `hasIcon('rocket')`, `hasIcon('a-arrow-down')`, `hasIcon('dice-1')` true; `hasIcon('Rocket')` false; `iconTags('rocket')` contains `'launch'`; every name in `iconNames()` has an `iconNode`; fewer than 1% of tag-index names lack a shape (log them).
  - `icon-path.test.ts`: `placePath('M1 2l3 4h5v6z', 2, 10, 20)` === `'M12 24L18 32H28V44Z'`; relative arc `'M0 0a2 2 0 0 1 4 0'` with s=3, dx=dy=0 → `'M0 0A6 6 0 0 1 12 0'`; `placePath('M.5-.09', 1, 0, 0)` → `'M0.5 -0.09'`; `nodePath('circle', {cx:'12',cy:'12',r:'10'})` starts `'M2 12A10 10'`; `iconItems('rocket', { box: {x:100,y:200,width:48,height:96}, color:'ink' })` → 4 paths, stroke width 4, every coordinate in `d` within x∈[100,148], y∈[224,272] (box centred vertically); `iconItems('nope', …)` → `[]`; an icon with a `fill="currentColor"` circle (`'tags'`) has one item with `fill` set.
- [ ] **Step 4: Run** `pnpm --filter @reelsmith/viz exec vitest run src/domain/icons` → FAIL.
- [ ] **Step 5: Implement** `lucide-icons.ts` and `icon-path.ts` (domain, no `node:` imports; JSON imported `with { type: 'json' }` like `layout/world-atlas.ts`).
- [ ] **Step 6: Run** the icons tests → PASS. Check `pnpm --filter @reelsmith/viz typecheck` once (types of the `lucide` import).
- [ ] **Step 7: Commit** `feat(viz): bundle Lucide icons as display-list paths` — body: `lucide 1.94.0 (ISC); tag index from lucide-static 1.94.0 (ISC), sha256 <…>`.

### Task 3: Shared glyph slot

**Files:**

- Create: `packages/viz/src/domain/glyph.ts`, `packages/viz/src/domain/glyph.test.ts`
- Modify: `packages/viz/src/index.ts` (export `glyphSlot`, `parseGlyph`, `glyphItems`, `type Glyph`)

**Interfaces:**

- Consumes: `hasIcon`, `iconNames` (Task 2), `iconItems` (Task 2), `emojiCode` (`emoji-moments.ts`), `packEmojis` (`emoji-assets.ts`), `closestKey` (`@reelsmith/schema`, as in `validate-visual.ts`).
- Produces:
  - `type Glyph = { kind: 'icon'; name: string } | { kind: 'emoji'; code: string }`
  - `parseGlyph(value: string): Glyph | undefined`
  - `glyphSlot`: zod string, trimmed, ≤ 64 chars, transformed to `Glyph`; errors (exact copy): bad prefix → `glyph must be "icon:<name>" (find one with find_icon) or "emoji:<emoji>"`; unknown icon → `no Lucide icon "<name>"; closest: <a>, <b>, <c> (or call find_icon)`; emoji not in pack → `emoji "<input>" is not in the emoji pack; use one list_assets lists, or an icon`.
  - `glyphItems(glyph: Glyph, place: { box: Box; color: DisplayColor; opacity?: number }): DisplayItem[]` — icon → `iconItems`; emoji → one `image` item, ref `emoji:<code>`, square of side `min(w,h)` centred in `box`.

- [ ] **Step 1: Failing tests** (`glyph.test.ts`): `glyphSlot.parse('icon:rocket')` → `{kind:'icon',name:'rocket'}`; `'emoji:🔥'` and `'emoji:1f525'` and `' emoji:🔥️ '` (FE0F) → `{kind:'emoji',code:'1f525'}`; `'icon:Rocket'` fails with a message containing `closest: rocket`; `'icon:rocket-ship'` fails mentioning `find_icon`; `'emoji:🦄'` (not in pack — pick one confirmed absent after Task 1) fails with `not in the emoji pack`; `'rocket'` fails with the bad-prefix message; `glyphItems({kind:'emoji',code:'1f525'}, {box:{x:0,y:0,width:100,height:60},color:'ink'})` → one image `{ref:'emoji:1f525', x:20, y:0, width:60, height:60}`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(viz): shared glyphSlot for icon: and emoji: refs`.

### Task 4: `find_icon` MCP tool

**Files:**

- Create: `packages/viz/src/domain/icons/find-icons.ts` (+ `.test.ts`), `packages/mcp/src/adapters/tools/find-icon.tool.ts`, `packages/mcp/test/tools/find-icon.test.ts`
- Modify: `packages/viz/src/index.ts` (export `findIcons`, `type IconMatch`), `packages/mcp/src/server.ts` (register, `TOOL_NAMES`, one clause in `INSTRUCTIONS`' Optional line), `packages/mcp/README.md` (tools table row), `docs/decisions/0003-package-apis.md` (viz exports, mcp tool)

**Interfaces:**

- Consumes: `iconNames`, `iconTags` (Task 2); `EMOJI_TABLE` (Task 1).
- Produces: `findIcons(query: string, limit = 6): { icons: readonly IconMatch[]; emojis: readonly string[] }`, `IconMatch = { name: string; glyph: string /* "icon:<name>" */; tags: readonly string[] /* first 5 */ }`, `emojis` = up to 3 `"emoji:<char>"` from table rows whose words or name match a query word.
- Algorithm (fixed): lowercase, split on non-letters/digits, drop glue words (reuse Task 1's list as an exported `GLUE_WORDS`), each word expanded with the English words of any emoji row containing it (so `paisa` → `money cash …`). Score per icon = Σ over expanded words: name equals word 100, a name part (split on `-`) equals word 40, a tag equals word 20, a tag starts with word (word ≥ 3 chars) 5; original query words count double expanded ones. Ties → shorter name, then alphabetical. Score 0 never returned.
- Tool: `find_icon`, input `{ query: z.string().trim().min(1).max(80).describe('what the icon should show, in plain words, e.g. "money" or "rocket launch"') }`, `annotations: { readOnlyHint: true, openWorldHint: false }`, calls `findIcons` directly (pure lookup; no port, no container change). Reply lines: `query: …`, `icons (N):` then `  icon:<name> (tags: a, b, c)`, then `emoji: …` when any, then `next: put one in a visual's glyph field (e.g. key-word { "glyph": "icon:rocket" }) and check it with plan_edit or revise.` No match at all: `isError` false, line `no icon matched "<q>"; try a simpler English word (money, time, growth) or an emoji` plus the emoji line if any. Structured: `{ query, icons, emojis }`.

- [ ] **Step 1: Failing viz tests** (`find-icons.test.ts`): `findIcons('rocket').icons[0].name === 'rocket'`; `findIcons('money').icons.length > 0` and every result's tags or name includes `money`/`cash`/`dollar`-ish (assert the top result has `money` in name or tags); `findIcons('paisa').icons.length > 0` and `emojis` contains `'emoji:💰'`; `findIcons('time is money')` top 6 includes at least one clock-ish (`name` contains `clock` or tags contain `time`) and one money-ish; `findIcons('zzqqx')` → `{ icons: [], emojis: [] }`; length ≤ `limit`.
- [ ] **Step 2: Run** → FAIL; **Step 3: Implement `findIcons`**; **Step 4: Run** → PASS.
- [ ] **Step 5: Failing tool test** (`test/tools/find-icon.test.ts` on `startHarness()`): `find_icon {query:'rocket'}` text contains `icon:rocket` and a `next:` line, structured `icons[0].glyph === 'icon:rocket'`; `{query:'zzqqx'}` not `isError`, text contains `no icon matched`; empty query → schema error. Also `test/unit/container.test.ts` / `test/tools/flow.test.ts` pass once `TOOL_NAMES` lists it.
- [ ] **Step 6: Run** `pnpm --filter @reelsmith/mcp exec vitest run test/tools/find-icon.test.ts test/unit/container.test.ts test/tools/flow.test.ts` → FAIL, implement the tool + registration, run → PASS.
- [ ] **Step 7: Commit** `feat(mcp): find_icon tool suggests Lucide icons and emoji for a query`.

### Task 5: Glyph in `key-word`, and render resolves `emoji:` refs in visuals

**Files:**

- Modify: `packages/viz/src/templates/key-word/slots.schema.ts`, `key-word.template.ts`, `key-word.test.ts`; `packages/render/src/adapters/fs-image-source.adapter.ts`, `packages/render/src/create-renderer.ts`; the place render turns `missingImages` into an issue (find it from `VisualPass.missingImages`) so an `emoji:` ref gets the install hint.
- Test: `packages/render/src/adapters/fs-image-source.adapter.test.ts` (create or extend), the missing-image issue's existing test.

**Interfaces:**

- Consumes: `glyphSlot`, `glyphItems` (Task 3).
- Produces: `KeyWordSlots.glyph?: Glyph`; `FsImageSourceOptions.emoji?: { dir: string; fileFor: (code: string) => string }` — `image('emoji:<code>')` decodes `join(dir, fileFor(code))` through the same decode/cache path (the absolute-path check applies to the joined path); without `emoji` such refs stay undefined as today.
- Layout (key-word): glyph square of side `round(min(0.6 * box.width, 1.4 * wordFontPx))` centred above the word block, gap `round(0.3 * minTextPx)`; the room for the word shrinks by side + gap; glyph colour `'accent'` (on a white stage `'ink'`); glyph fades with `motion.value` like the word. Without `glyph` the items are exactly today's.

- [ ] **Step 1: Failing viz tests** (`key-word.test.ts`): with `glyph: 'icon:rocket'` the frame has path items whose `d` coordinates sit above the first word text item's `y`, inside `ctx.box`; with `glyph: 'emoji:🔥'` one image item `ref: 'emoji:1f525'` above the word; without glyph the items equal today's (compare with the template's output for the example data captured before the change in the same test via `toEqual` on the example's frame — the absent snapshot test also guards this); every canvas × layout still passes `test/contract/templates.contract.test.ts` with a glyph (add the glyph case to that test's extra data list if it has one, else a local loop over `['9:16','16:9','1:1']` asserting `validateVisual` returns no errors).
- [ ] **Step 2: Run** `pnpm --filter @reelsmith/viz exec vitest run src/templates/key-word test/contract test/proof/absent-snapshot.test.ts` → the new tests FAIL, the absent snapshot PASSES.
- [ ] **Step 3: Implement** the slot and layout; update the template `summary` to append `, glyph? ("icon:<name>" from find_icon or "emoji:<emoji>", drawn above the word)`.
- [ ] **Step 4: Run** → PASS (absent snapshot unchanged).
- [ ] **Step 5: Failing render tests**: `createFsImageSource({ emoji: { dir: <tmp dir with a 4×4 PNG written by @napi-rs/canvas>, fileFor: (c) => `noto/emoji_u${c}.png` } }).image('emoji:1f525')` returns a 4×4 image; without the option → undefined; missing file → undefined. The missing-images issue for `emoji:1f525` carries the hint `install_assets { "ids": ["emoji:noto"] }`.
- [ ] **Step 6: Implement** (create-renderer: `createFsImageSource(deps.emojis === undefined ? {} : { emoji: deps.emojis })` when `deps.images` is absent); **run** `pnpm --filter @reelsmith/render exec vitest run <those files>` → PASS.
- [ ] **Step 7: Commit** `feat(viz,render): key-word takes a glyph; visuals draw emoji from the emoji pack`.

### Task 6: Named entrances exposed to agents (#19)

**Files:**

- Modify: `packages/viz/src/domain/slots.ts` (add `entranceSlot`), `packages/viz/src/domain/template.ts` (`defineTemplate`), `packages/viz/src/application/validate-visual.ts` (split warning), `packages/viz/src/index.ts` (export `entranceSlot`, `ENTRANCE_NAMES`)
- Test: `packages/viz/src/domain/template.test.ts` (create or extend), `packages/viz/src/application/validate-visual.test.ts`

**Interfaces:**

- Produces: `entranceSlot = z.enum(ENTRANCE_NAMES).optional()` with error `entrance must be one of: fade, rise, pop, bounce, slide-up, slide-left, draw-on, count-up, type`. 3B's scene pieces reuse it.
- `defineTemplate`: before `validate`, `frame` and `actionTargets` parse, when `data` is a plain object with an `entrance` key, split it off: the rest goes to `spec.slots`; `entrance` is checked with `entranceSlot` and its issue reported as `SLOT_INVALID` at `data.entrance`. Templates never see `entrance` (render reads it from `visual.data` through `entranceFor`, unchanged). A template whose own slots define `entrance` keeps it (check `'entrance' in shape` is not needed today; note it in a comment).
- `validateVisual`: `entrance` set on `layout: 'split'` → warning `ENTRANCE_ON_SPLIT`, path `data.entrance`, message `A split cuts in hard, so entrance "<name>" never plays.`, hint `Use full-screen or lower-plate to see it, or drop entrance.`
- `entranceFor` / `visual-frame.ts` unchanged.

- [ ] **Step 1: Failing tests**: for every template in `listTemplates()`, `t.validate({ ...t.example, entrance: 'pop' })` → `[]`, and `t.frame({ ...t.example, entrance: 'pop' }, ctx)` equals `t.frame(t.example, ctx)` (same settled ctx; render applies the entrance outside); `validate({ ...example, entrance: 'zoom' })` → one `SLOT_INVALID` at `data.entrance` whose message lists the nine names; `validateVisual` with `layout: 'split'` + `entrance: 'pop'` → contains `ENTRANCE_ON_SPLIT` (warning); with `full-screen` → no such warning; `entrance` absent → issues identical to today.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** the two test files + `test/proof/absent-snapshot.test.ts` + `test/contract/templates.contract.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(viz): every template takes a named data.entrance`.

### Task 7: Agent-facing docs and list_assets

**Files:**

- Modify: `packages/mcp/src/adapters/tools/list-assets.tool.ts` (two lines after the templates list), `packages/mcp/test/tools/list-assets.test.ts` (or wherever list_assets text is asserted), `styles/mural/GUIDE.md`, `skills/reelsmith-visuals/SKILL.md`, `packages/viz/README.md`, `.claude/skills/add-visual-template/SKILL.md`, a changeset (`.changeset/motion-p3a.md`: `@reelsmith/viz` minor, `@reelsmith/mcp` minor, `@reelsmith/render` patch), `docs/research/stock-broll-retrieval.md` B.11 rows stay "Planned" (the master flips them on landing).

**Interfaces:** list_assets adds exactly these lines after the template rows:

- `  every template also takes data.entrance: fade, rise, pop, bounce, slide-up, slide-left, draw-on, count-up, type (absent: the style's motion family; a split never plays it)`
- `  glyphs (key-word's glyph): "icon:<name>" (any Lucide icon; find_icon finds one) or "emoji:<emoji>" (the emoji pack, install_assets emoji:noto)`

- [ ] **Step 1: Failing test**: list_assets text contains `data.entrance:` and `find_icon`.
- [ ] **Step 2: Implement**, run the list_assets test → PASS.
- [ ] **Step 3: GUIDE.md** (≤ 33 500 bytes after the edit, check with `wc -c`): trim wording elsewhere first, then add ≤ 3 short lines under the visuals section: glyph on key-word via `find_icon`, `data.entrance` names and when to use `pop` vs `slide-up`, one entrance style per reel unless a beat calls for a change. Skill `reelsmith-visuals/SKILL.md`: the same in ≤ 6 lines. viz README: rows for `glyphSlot`/`glyphItems`, `findIcons`, `entranceSlot`. `add-visual-template/SKILL.md`: one line "pictures of things: use `glyphSlot` + `glyphItems`; `data.entrance` is handled for you".
- [ ] **Step 4: Commit** `docs: glyphs, find_icon and named entrances for agents`.

---

## Final whole-branch review (after Task 7)

Dispatch one reviewer on the full diff `git diff main...feat/motion-p3a` against this plan and the Review Focus list; fix findings; then message the master "Phase 3A ready" with the commit list, test files run, and these known behaviour changes: (1) more words trigger auto emoji pops (Task 1), (2) users with the old emoji pack see `emoji:noto` as available again until they reinstall.
