import {
  engineError,
  err,
  ok,
  type Canvas,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { colorProblem, isNumber, keyProblem, nested, type Fail } from './caption-look.js';
import {
  BROLL_CANVASES,
  IDENTITY,
  type BrollCardLook,
  type BrollMotionValues,
  type BrollTransition,
} from './broll-style-types.js';
import { isObject, type JsonObject } from './lottie-json.js';

/** Field checks for broll.json (see parseBrollStyle). Each returns a Result with the field path on error. */
export type Parsed<T> = Result<T, EngineError>;

export interface Ctx {
  readonly styleId: string;
}

const ID = /^[a-z0-9-]{1,40}$/;
const TRANSITION_KEYS = [
  'label',
  'durationMs',
  'minMs',
  'easing',
  'from',
  'to',
  'sound',
  'leadMs',
  'gainDb',
];
const MOTION_KEYS = ['opacity', 'xPct', 'yPct', 'scale'];
const CARD_KEYS = ['boxes', 'radiusPx', 'frame', 'dimOpacity'];

export function failWith(ctx: Ctx): Fail {
  return (path, problem, hint) =>
    engineError(
      'BROLL_STYLE_INVALID',
      `Style "${ctx.styleId}": broll.json ${path} ${problem}.`,
      hint ?? 'See "B-roll (broll.json)" in docs/styles/slot-contract.md.',
    );
}

interface Rule {
  readonly min: number;
  readonly max?: number;
  readonly fail: Fail;
}

export function numberIn(json: JsonObject, key: string, rule: Rule): Parsed<number> {
  const value = json[key];
  const { min, max, fail } = rule;
  if (isNumber(value) && value >= min && (max === undefined || value <= max)) return ok(value);
  const text = max === undefined ? `${String(min)} or more` : `${String(min)} to ${String(max)}`;
  return err(fail(key, `must be a number from ${text}`));
}

export function objectAt(
  json: JsonObject,
  key: string,
  check: { keys: readonly string[]; fail: Fail },
): Parsed<JsonObject> {
  const value = json[key];
  if (!isObject(value)) return err(check.fail(key, 'must be an object'));
  const problem = keyProblem(value, check.keys, nested(check.fail, `${key}.`));
  return problem === undefined ? ok(value) : err(problem);
}

function motionLimit(name: string): { min: number; max?: number } {
  if (name === 'opacity') return { min: 0, max: 1 };
  return { min: name === 'scale' ? 0.01 : -1000 };
}

function parseMotion(json: JsonObject, key: 'from' | 'to', fail: Fail): Parsed<BrollMotionValues> {
  if (json[key] === undefined) return ok(IDENTITY);
  const object = objectAt(json, key, { keys: MOTION_KEYS, fail });
  if (!object.ok) return object;
  const out: Record<string, number> = { ...IDENTITY };
  for (const name of MOTION_KEYS) {
    if (object.value[name] === undefined) continue;
    const checked = numberIn(object.value, name, {
      ...motionLimit(name),
      fail: nested(fail, `${key}.`),
    });
    if (!checked.ok) return checked;
    out[name] = checked.value;
  }
  return ok(out as unknown as BrollMotionValues);
}

function parseEasing(json: JsonObject, fail: Fail): Parsed<BrollTransition['easing']> {
  const numbers: unknown[] = Array.isArray(json.easing) ? (json.easing as unknown[]) : [];
  const [x1, y1, x2, y2] = numbers;
  const inUnit = (x: unknown) => isNumber(x) && x >= 0 && x <= 1;
  if (numbers.length === 4 && inUnit(x1) && inUnit(x2) && isNumber(y1) && isNumber(y2)) {
    return ok([x1, y1, x2, y2] as [number, number, number, number]);
  }
  return err(fail('easing', 'must be [x1, y1, x2, y2] with x1 and x2 from 0 to 1'));
}

type Timing = Pick<BrollTransition, 'durationMs' | 'minMs' | 'leadMs' | 'gainDb'>;

function parseTiming(json: JsonObject, fail: Fail): Parsed<Timing> {
  const durationMs = numberIn(json, 'durationMs', { min: 0, fail });
  if (!durationMs.ok) return durationMs;
  const minMs = numberIn(json, 'minMs', { min: 0, max: durationMs.value, fail });
  if (!minMs.ok) return minMs;
  const leadMs = numberIn({ leadMs: json.leadMs ?? 0 }, 'leadMs', { min: 0, fail });
  if (!leadMs.ok) return leadMs;
  const gain = numberIn({ gainDb: json.gainDb ?? -8 }, 'gainDb', { min: -60, max: 0, fail });
  if (!gain.ok) return gain;
  return ok({
    durationMs: durationMs.value,
    minMs: minMs.value,
    leadMs: leadMs.value,
    gainDb: gain.value,
  });
}

function parseMotions(json: JsonObject, fail: Fail) {
  const from = parseMotion(json, 'from', fail);
  if (!from.ok) return from;
  const to = parseMotion(json, 'to', fail);
  return to.ok ? ok({ from: from.value, to: to.value }) : to;
}

function parseTransition(raw: unknown, fail: Fail): Parsed<BrollTransition> {
  if (!isObject(raw)) return err(fail('', 'must be an object'));
  const keys = keyProblem(raw, TRANSITION_KEYS, fail);
  if (keys !== undefined) return err(keys);
  const { label, sound } = raw;
  if (typeof label !== 'string' || label === '') {
    return err(fail('label', 'must be a non-empty string'));
  }
  if (typeof sound !== 'string' || sound === '') {
    return err(fail('sound', 'must be an SFX id or "none"'));
  }
  const timing = parseTiming(raw, fail);
  if (!timing.ok) return timing;
  const easing = parseEasing(raw, fail);
  if (!easing.ok) return easing;
  const motions = parseMotions(raw, fail);
  if (!motions.ok) return motions;
  return ok({ label, sound, ...timing.value, easing: easing.value, ...motions.value });
}

export function parseTransitions(
  json: JsonObject,
  fail: Fail,
): Parsed<Readonly<Record<string, BrollTransition>>> {
  const { transitions } = json;
  if (!isObject(transitions) || Object.keys(transitions).length === 0) {
    return err(fail('transitions', 'must be an object with at least one transition'));
  }
  const out: Record<string, BrollTransition> = {};
  for (const [id, raw] of Object.entries(transitions)) {
    if (!ID.test(id)) {
      return err(fail(`transitions.${id}`, 'is not a valid id', 'Use 1–40 of a-z, 0-9 and "-".'));
    }
    const parsed = parseTransition(raw, nested(fail, `transitions.${id}.`));
    if (!parsed.ok) return parsed;
    out[id] = parsed.value;
  }
  return ok(out);
}

function parseBox(box: unknown, fail: Fail): Parsed<{ widthPx: number; heightPx: number }> {
  if (!isObject(box)) return err(fail('', 'must be { widthPx, heightPx }'));
  const widthPx = numberIn(box, 'widthPx', { min: 1, fail });
  if (!widthPx.ok) return widthPx;
  const heightPx = numberIn(box, 'heightPx', { min: 1, fail });
  return heightPx.ok ? ok({ widthPx: widthPx.value, heightPx: heightPx.value }) : heightPx;
}

function parseBoxes(raw: unknown, fail: Fail): Parsed<BrollCardLook['boxes']> {
  if (!isObject(raw) || !Object.hasOwn(raw, '9:16')) {
    return err(fail('card.boxes', 'must be an object with at least a "9:16" box'));
  }
  const out: Partial<Record<Canvas, { widthPx: number; heightPx: number }>> = {};
  for (const [canvas, box] of Object.entries(raw)) {
    const hint = `Use one of ${BROLL_CANVASES.join(', ')}.`;
    if (!BROLL_CANVASES.includes(canvas as Canvas)) {
      return err(fail(`card.boxes.${canvas}`, 'is not a canvas', hint));
    }
    const parsed = parseBox(box, nested(fail, `card.boxes.${canvas}.`));
    if (!parsed.ok) return parsed;
    out[canvas as Canvas] = parsed.value;
  }
  return ok(out);
}

function parseFrame(card: JsonObject, top: Fail): Parsed<BrollCardLook['frame']> {
  const fail = nested(top, 'card.');
  const frame = card.frame;
  if (!isObject(frame)) return err(fail('frame', 'must be { color, widthPx }'));
  const inner = nested(fail, 'frame.');
  const keys = keyProblem(frame, ['color', 'widthPx'], inner);
  if (keys !== undefined) return err(keys);
  const color = colorProblem(frame, 'color', inner);
  if (color !== undefined) return err(color);
  const widthPx = numberIn(frame, 'widthPx', { min: 0, fail: inner });
  return widthPx.ok ? ok({ color: frame.color as string, widthPx: widthPx.value }) : widthPx;
}

export function parseCard(json: JsonObject, top: Fail): Parsed<BrollCardLook> {
  const object = objectAt(json, 'card', { keys: CARD_KEYS, fail: top });
  if (!object.ok) return object;
  const fail = nested(top, 'card.');
  const boxes = parseBoxes(object.value.boxes, top);
  if (!boxes.ok) return boxes;
  const radiusPx = numberIn(object.value, 'radiusPx', { min: 0, fail });
  if (!radiusPx.ok) return radiusPx;
  const dimOpacity = numberIn(object.value, 'dimOpacity', { min: 0, max: 1, fail });
  if (!dimOpacity.ok) return dimOpacity;
  const frame = parseFrame(object.value, top);
  if (!frame.ok) return frame;
  return ok({
    boxes: boxes.value,
    radiusPx: radiusPx.value,
    frame: frame.value,
    dimOpacity: dimOpacity.value,
  });
}
