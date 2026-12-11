import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  CAPTION_LIMITS,
  DEFAULT_LINE_RULE,
  type Highlight,
  type Treatment,
} from './caption-axes.js';
import { parseHighlight, parseLineRule, parseTreatment } from './caption-axes-parse.js';
import {
  failWith,
  fontFamily,
  keyProblem,
  nested,
  parseCaptionLook,
  shapeProblem,
  toDesign,
  type Check,
  type CaptionLookContext,
  type Fail,
} from './caption-look.js';
import type { CaptionDesign } from './caption-paint.js';
import { roomFor, translationRoomProblem } from './caption-room.js';
import { withTranslation } from './caption-translation-look.js';
import { parseWordLooks, type WordLooks } from './caption-word-looks.js';
import { safeBox, type Size } from './geometry.js';
import { isObject, type JsonObject } from './lottie-json.js';

interface CaptionPresetEntry {
  readonly label: string;
  readonly description?: string;
  readonly design: CaptionDesign;
}

export interface CaptionPresetSet {
  readonly defaultId: string;
  readonly presets: ReadonlyMap<string, CaptionPresetEntry>;
}

const IMPLICIT_PRESET_ID = 'default';

const ID = /^[a-z0-9-]{1,40}$/;
const OVERRIDES = [
  'label',
  'description',
  'lines',
  'treatment',
  'highlight',
  'font',
  'sizePx',
  'lineHeight',
  'color',
  'highlightColor',
  'emphasisColor',
  'stroke',
  'bottomY',
  'uppercase',
  'translation',
  'wobble',
  'emphasisGradient',
  'emphasisScale',
];
const NOT_BASE = ['defaultPreset', 'presets'];
/** Extra padding the engine adds around a treatment: a strong shadow, or a plate's larger pad. */
const STRONG_EXTRA_PX = 16;

export function implicitPresetSet(design: CaptionDesign): CaptionPresetSet {
  const entry: CaptionPresetEntry = { label: 'Default', design };
  return { defaultId: IMPLICIT_PRESET_ID, presets: new Map([[IMPLICIT_PRESET_ID, entry]]) };
}

interface Axes {
  readonly lines: CaptionDesign['lines'];
  readonly treatment: CaptionDesign['treatment'];
  readonly highlight: CaptionDesign['highlight'];
}

interface AxisSpec<T> {
  readonly key: string;
  readonly parse: (json: unknown, path: string, fail: Fail) => Result<T, EngineError>;
  readonly fallback: T;
}

function axis<T>(source: { json: JsonObject; fail: Fail }, spec: AxisSpec<T>) {
  const { json, fail } = source;
  return spec.key in json ? spec.parse(json[spec.key], spec.key, fail) : ok(spec.fallback);
}

function parseAxes(json: JsonObject, fail: Fail): Result<Axes, EngineError> {
  const source = { json, fail };
  const lines = axis(source, { key: 'lines', parse: parseLineRule, fallback: DEFAULT_LINE_RULE });
  if (!lines.ok) return lines;
  const treatment = axis<Treatment>(source, {
    key: 'treatment',
    parse: parseTreatment,
    fallback: { kind: 'soft' },
  });
  if (!treatment.ok) return treatment;
  const highlight = axis<Highlight>(source, {
    key: 'highlight',
    parse: parseHighlight,
    fallback: { kind: 'colour' },
  });
  if (!highlight.ok) return highlight;
  return ok({ lines: lines.value, treatment: treatment.value, highlight: highlight.value });
}

function treatmentProblem(axes: Axes, json: JsonObject, check: Check): EngineError | undefined {
  const { fail } = check;
  const { treatment } = axes;
  const stroke = json.stroke as { widthPx: number } | undefined;
  if (treatment.kind === 'outline' && (stroke === undefined || stroke.widthPx <= 0)) {
    return fail('treatment', 'is "outline" but the preset has no stroke with widthPx above 0');
  }
  if (treatment.kind !== 'box' || treatment.shape === 'block') return undefined;
  // A line plate spans cap height + descent + 2·padY, about sizePx + 2·padY for a caption font
  // (Anton: 0.98 em), so it clears the next line's plate while 2·padY stays under the gap.
  const gap =
    Math.round((json.sizePx as number) * (json.lineHeight as number)) - (json.sizePx as number);
  if (treatment.padY * 2 < gap) return undefined;
  return fail(
    'treatment.padY',
    `is too tall: line plates would overlap each other (padY × 2 must stay under ${String(gap)})`,
    'Use `shape: block` or a smaller padY.',
  );
}

function treatmentPad(treatment: Treatment): number {
  if (treatment.kind === 'strong') return STRONG_EXTRA_PX;
  if (treatment.kind === 'glow') return treatment.blurPx;
  return treatment.kind === 'box' ? Math.max(treatment.padX, treatment.padY) : 0;
}

/** Room a rising word starts below its place, and a tilted half of the widest word reaches. */
function extraPad(axes: Axes, looks: WordLooks, designSize: Size): number {
  const { highlight } = axes;
  const rise = highlight.kind === 'build' ? highlight.risePx + (highlight.blurPx ?? 0) : 0;
  const { wobble } = looks;
  const halfWidth = safeBox(designSize).width / 2;
  const tilt =
    wobble === undefined
      ? 0
      : Math.ceil(halfWidth * Math.sin((wobble.deg * Math.PI) / 180)) + wobble.px;
  return treatmentPad(axes.treatment) + rise + tilt;
}

function overrideProblem(merged: JsonObject, fail: Fail): EngineError | undefined {
  const max = CAPTION_LIMITS.maxSizePx;
  const size = merged.sizePx;
  if (typeof size === 'number' && size > max) {
    return fail('sizePx', `must be at most ${String(max)} (px)`);
  }
  return undefined;
}

function labelProblem(json: JsonObject, fail: Fail): EngineError | undefined {
  if (typeof json.label !== 'string' || json.label === '') {
    return fail('label', 'is required and must be a non-empty string');
  }
  const { description } = json;
  if (description !== undefined && typeof description !== 'string') {
    return fail('description', 'must be a string');
  }
  return undefined;
}

/** The preset's per-word extras; an emphasis scale never comes with a pop (one growth per look). */
function wordLooksFor(raw: JsonObject, axes: Axes, fail: Fail): Result<WordLooks, EngineError> {
  const looks = parseWordLooks(raw, fail);
  if (!looks.ok || looks.value.emphasisScale === undefined) return looks;
  if (axes.highlight.kind !== 'pop') return looks;
  return err(fail('emphasisScale', 'cannot be used with the pop highlight', 'Pick one.'));
}

interface PresetSource {
  readonly base: JsonObject;
  readonly ctx: CaptionLookContext;
  readonly fail: Fail;
}

function parsePreset(
  raw: unknown,
  { base, ctx, fail }: PresetSource,
): Result<CaptionPresetEntry, EngineError> {
  if (!isObject(raw)) return err(fail('(the preset)', 'must be an object'));
  const keys = keyProblem(raw, OVERRIDES, fail) ?? labelProblem(raw, fail);
  if (keys !== undefined) return err(keys);
  const merged: JsonObject = { ...base, ...raw };
  const axes = parseAxes(raw, fail);
  if (!axes.ok) return axes;
  const looks = wordLooksFor(raw, axes.value, fail);
  if (!looks.ok) return looks;
  const sized = { ...axes.value, ...looks.value };
  const check: Check = { fail, designSize: ctx.designSize, room: roomFor(sized, merged) };
  const problem =
    overrideProblem(merged, fail) ??
    shapeProblem(merged, check) ??
    treatmentProblem(axes.value, merged, check);
  if (problem !== undefined) return err(problem);
  return buildEntry(raw, { merged, axes: axes.value, looks: looks.value, ctx, fail });
}

interface EntryParts extends Omit<PresetSource, 'base'> {
  readonly merged: JsonObject;
  readonly axes: Axes;
  readonly looks: WordLooks;
}

function buildEntry(
  raw: JsonObject,
  { merged, axes, looks, ctx, fail }: EntryParts,
): Result<CaptionPresetEntry, EngineError> {
  const family = fontFamily(merged, ctx, fail);
  if (!family.ok) return family;
  const flat = toDesign(merged, { ...ctx, family: family.value });
  const padPx = flat.padPx + extraPad(axes, looks, ctx.designSize);
  const styled = { ...flat, ...axes, ...looks, padPx };
  const design = withTranslation(styled, { json: merged, fail, ctx });
  if (!design.ok) return design;
  const room = translationRoomProblem(design.value, { fail, designSize: ctx.designSize });
  if (room !== undefined) return err(room);
  const description = typeof raw.description === 'string' ? { description: raw.description } : {};
  return ok({ label: raw.label as string, ...description, design: design.value });
}

function parseEach(
  presets: JsonObject,
  base: JsonObject,
  ctx: CaptionLookContext,
): Result<Map<string, CaptionPresetEntry>, EngineError> {
  const out = new Map<string, CaptionPresetEntry>();
  const top = failWith(ctx);
  for (const [id, raw] of Object.entries(presets)) {
    if (!ID.test(id)) {
      return err(top(`presets.${id}`, 'is not a valid preset id', 'Use 1–40 of a-z, 0-9 and "-".'));
    }
    const entry = parsePreset(raw, { base, ctx, fail: nested(top, `presets.${id}.`) });
    if (!entry.ok) return entry;
    out.set(id, entry.value);
  }
  return ok(out);
}

export function parseCaptionPresets(
  json: unknown,
  ctx: CaptionLookContext,
): Result<CaptionPresetSet, EngineError> {
  const baseDesign = parseCaptionLook(json, ctx);
  if (!baseDesign.ok) return baseDesign;
  const file = json as JsonObject;
  const fail = failWith(ctx);
  const withBlock = withTranslation(baseDesign.value, { json: file, fail, ctx });
  if (!withBlock.ok) return withBlock;
  const room = translationRoomProblem(withBlock.value, { fail, designSize: ctx.designSize });
  if (room !== undefined) return err(room);
  if (!('presets' in file)) return ok(implicitPresetSet(withBlock.value));
  const { presets } = file;
  if (!isObject(presets) || Object.keys(presets).length === 0) {
    return err(fail('presets', 'must be an object with at least one preset'));
  }
  const defaultId = file.defaultPreset;
  if (typeof defaultId !== 'string' || !Object.hasOwn(presets, defaultId)) {
    return err(fail('defaultPreset', 'must name one of the keys of `presets`'));
  }
  const base = Object.fromEntries(Object.entries(file).filter(([key]) => !NOT_BASE.includes(key)));
  const parsed = parseEach(presets, base, ctx);
  return parsed.ok ? ok({ defaultId, presets: parsed.value }) : parsed;
}
