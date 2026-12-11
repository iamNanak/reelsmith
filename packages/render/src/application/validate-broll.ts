import {
  BROLL_MAX_UPSCALE,
  brollSources,
  canvasSize,
  buildTimeline,
  closestKey,
  resolveAnchor,
  splitRow,
  type Analysis,
  type BrollItem,
  type Canvas,
  type EditPlan,
  type PlanIssue,
  type Timeline,
} from '@reelsmith/schema';
import { enlargement } from '../domain/broll-layout.js';
import { SOUND_STACK_MS, type IndexedSound } from '../domain/broll-sounds.js';
import { clipFrameMs, type BrollMedia, type BrollMediaMap } from '../domain/broll-media.js';
import { BROLL_STYLE_DEFAULTS, type BrollStyle } from '../domain/broll-style.js';
import { designSizeOf, frameLayout } from '../domain/frame-layout.js';
import type { StyleSource } from '../ports/style-source.port.js';
import { createIndexedBrollSounds } from './broll-sounds-for.js';
import {
  cardPlacement,
  overlayPlacement,
  sequencePlacement,
  splitPlacement,
  wholeFramePlacement,
  type BrollPlacement,
  type PlacementInput,
} from './broll-place.js';

/**
 * The B-roll checks that need the style or the probed files (decision 0014), shared by
 * plan_edit and render so both report the same warnings. Schema checks the plan against the
 * analysis; the hook rule is in hook-overlaps.ts. Ids without media facts skip the file checks.
 */
export type ValidateBroll = (
  plan: EditPlan,
  analysis: Analysis,
  media: BrollMediaMap,
) => Promise<PlanIssue[]>;

/** A picture blown up more than this many times looks soft. */
const LOW_RES_FACTOR = 2;

const SPLITS: readonly string[] = ['split-top', 'split-bottom'];

function styleDefaults(styleId: string): PlanIssue {
  return {
    severity: 'warning',
    code: 'BROLL_STYLE_DEFAULTS',
    path: 'broll',
    message: `Style "${styleId}" has no B-roll look (broll.json), so B-roll uses the plain built-in one.`,
    hint: 'Nothing to fix; pick a style that lists B-roll transitions in list_assets for its own look.',
  };
}

function unknownTransition(item: BrollItem, at: number, style: BrollStyle): PlanIssue[] {
  const named = item.transition;
  if (named === undefined || Object.hasOwn(style.transitions, named)) return [];
  const known = Object.keys(style.transitions);
  const guess = closestKey(named, known);
  return [
    {
      severity: 'warning',
      code: 'BROLL_TRANSITION_UNKNOWN',
      path: `broll[${String(at)}].transition`,
      message: `The style has no B-roll transition "${named}", so "${style.defaultTransition}" is used. Its transitions: ${known.join(', ')}.`,
      hint: guess === undefined ? `Use one of: ${known.join(', ')}.` : `Did you mean "${guess}"?`,
    },
  ];
}

/** Splits cut in and out hard where they split (I4): a named transition is not used there. */
function splitTransition(item: BrollItem, at: number, plan: EditPlan): PlanIssue[] {
  const named = item.transition;
  if (!SPLITS.includes(item.layout) || named === undefined || named === 'none') return [];
  if (plan.canvases.every((canvas) => splitRow(canvasSize(canvas)) === undefined)) return [];
  return [
    {
      severity: 'warning',
      code: 'BROLL_IGNORED_FIELD',
      path: `broll[${String(at)}].transition`,
      message: `Split B-roll "${item.id}" cuts in and out without a transition, so "${named}" is not used where the screen splits.`,
      hint: 'Remove the transition, or use another layout if you want it to fade or slide.',
    },
  ];
}

function splitFallbacks(plan: EditPlan): PlanIssue[] {
  if (!(plan.broll ?? []).some((item) => SPLITS.includes(item.layout))) return [];
  return plan.canvases
    .filter((canvas) => splitRow(canvasSize(canvas)) === undefined)
    .map((canvas) => ({
      severity: 'warning',
      code: 'BROLL_SPLIT_FALLBACK',
      path: 'broll',
      message: `The ${canvas} canvas cannot split the screen, so split B-roll is drawn as a card there.`,
      hint: 'Split works on 9:16 and 1:1.',
    }));
}

/** Where the item's picture rests on `canvas`, as render places it before the captions. */
function placementOn(item: BrollItem, input: PlacementInput): BrollPlacement {
  const { layout } = item;
  if (layout === 'card') return cardPlacement(input);
  if (layout === 'overlay') {
    return overlayPlacement(input, { position: item.position ?? 'auto', speakers: [] });
  }
  if (layout === 'split-top' || layout === 'split-bottom') {
    const row = splitRow(canvasSize(input.canvas));
    return row === undefined ? cardPlacement(input) : splitPlacement(input, { row, layout });
  }
  if (layout === 'sequence') return sequencePlacement(input);
  return wholeFramePlacement(input, layout);
}

interface MediaCheck {
  readonly item: BrollItem;
  readonly at: number;
  readonly media: BrollMedia;
  readonly places: readonly PlacementInput[];
}

/** How far each canvas blows the picture up; a full-width sequence caps itself when drawn. */
function enlargements(check: MediaCheck): { canvas: string; times: number }[] {
  return check.places.flatMap((input) => {
    const { box, mode } = placementOn(check.item, input);
    if (mode === 'full-width') return [];
    return [{ canvas: input.canvas, times: enlargement(check.media, box, mode) }];
  });
}

function lowRes(check: MediaCheck): PlanIssue[] {
  const { item, media } = check;
  const all = enlargements(check);
  const soft = all.filter((one) => one.times > LOW_RES_FACTOR);
  const size = `${String(media.width)}×${String(media.height)}`;
  const path = `broll[${String(check.at)}].path`;
  if (soft.length > 0) {
    return [
      {
        severity: 'warning',
        code: 'BROLL_LOW_RES',
        path,
        message: `B-roll "${item.id}" is ${size}, under half its box on ${soft.map((p) => p.canvas).join(', ')}, so it will look soft.`,
        hint: 'Use a larger picture, or a smaller layout such as card or overlay.',
      },
    ];
  }
  const blown = all.filter((one) => one.times > BROLL_MAX_UPSCALE);
  if (blown.length === 0) return [];
  const most = Math.max(...blown.map((one) => one.times)).toFixed(2);
  return [
    {
      severity: 'warning',
      code: 'BROLL_UPSCALED',
      path,
      message: `B-roll "${item.id}" (${size}) is blown up ${most}x on ${blown.map((p) => p.canvas).join(', ')}; past ${String(BROLL_MAX_UPSCALE)}x it starts to look soft.`,
      hint: 'Use a larger picture, a card or overlay, or a sequence (it never scales past 1.3x).',
    },
  ];
}

function secs(ms: number): string {
  return (ms / 1000).toFixed(1);
}

function clipIssue(check: MediaCheck, issue: Omit<PlanIssue, 'path'>, field = 'path'): PlanIssue {
  return { ...issue, path: `broll[${String(check.at)}].${field}` };
}

/**
 * Length checks for a clip: under one whole frame left after the trim (FFmpeg's accurate seek
 * would read nothing), or shorter than its words (last frame held).
 */
function clipLength(check: MediaCheck, windowMs: number | undefined): PlanIssue[] {
  const { item, media } = check;
  if (media.durationMs === undefined) return [];
  const length = media.durationMs - (item.trimStartMs ?? 0);
  if (length < clipFrameMs(media)) {
    return [
      clipIssue(
        check,
        {
          severity: 'error',
          code: 'BROLL_TRIM_PAST_END',
          message: `B-roll "${item.id}" is only ${secs(media.durationMs)} s long, so trimStartMs ${String(item.trimStartMs ?? 0)} leaves not even one frame to play.`,
          hint: 'Use a trimStartMs at least one frame shorter than the clip.',
        },
        'trimStartMs',
      ),
    ];
  }
  if (windowMs === undefined || length >= windowMs) return [];
  return [
    clipIssue(check, {
      severity: 'warning',
      code: 'BROLL_CLIP_SHORT',
      message: `B-roll "${item.id}" is ${secs(length)} s after the trim but its words last ${secs(windowMs)} s; its last frame is held.`,
      hint: 'Anchor it to fewer words, use a longer clip, or accept the held last frame.',
    }),
  ];
}

function clipIssues(check: MediaCheck, windowMs: number | undefined): PlanIssue[] {
  const { item, media } = check;
  if (media.animated === true) {
    if (item.trimStartMs === undefined) return [];
    return [
      clipIssue(
        check,
        {
          severity: 'warning',
          code: 'BROLL_IGNORED_FIELD',
          message: `B-roll "${item.id}" is an animated picture that loops, so trimStartMs is ignored.`,
          hint: 'Remove trimStartMs; it is for video clips.',
        },
        'trimStartMs',
      ),
    ];
  }
  const hdr: PlanIssue[] =
    media.hdr === true
      ? [
          clipIssue(check, {
            severity: 'warning',
            code: 'BROLL_HDR_APPROXIMATE',
            message: `B-roll "${item.id}" is HDR, so its colours are only approximated.`,
            hint: 'Export the clip as SDR (H.264) for exact colours.',
          }),
        ]
      : [];
  return [...clipLength(check, windowMs), ...hdr];
}

function mediaIssues(check: MediaCheck, windowMs: number | undefined): PlanIssue[] {
  const { item, at, media } = check;
  if (media.kind === 'video') return [...clipIssues(check, windowMs), ...lowRes(check)];
  const ignored: PlanIssue[] =
    item.trimStartMs === undefined
      ? []
      : [
          {
            severity: 'warning',
            code: 'BROLL_IGNORED_FIELD',
            path: `broll[${String(at)}].trimStartMs`,
            message: `B-roll "${item.id}" is a picture, so trimStartMs is ignored.`,
            hint: 'Remove trimStartMs; it is for video clips.',
          },
        ];
  return [...ignored, ...lowRes(check)];
}

/**
 * A run (split-top or sequence with extraPaths) shows still pictures in turn: a video clip is
 * drawn only as a B-roll's single path, so one anywhere in a run is an error.
 */
function runVideos(item: BrollItem, at: number, media: BrollMediaMap): PlanIssue[] {
  if ((item.extraPaths ?? []).length === 0) return [];
  return brollSources(item).flatMap((source, n) => {
    const found = Object.hasOwn(media, source.key) ? media[source.key] : undefined;
    if (found?.kind !== 'video') return [];
    const where = n === 0 ? 'path' : `extraPaths[${String(n - 1)}]`;
    return [
      {
        severity: 'error' as const,
        code: 'BROLL_VIDEO_IN_RUN',
        path: `broll[${String(at)}].${where}`,
        message: `B-roll "${item.id}" picture ${String(n + 1)} is a video clip; pictures that take turns (extraPaths) must all be still pictures.`,
        hint: 'Use a still from the clip, or give the clip its own B-roll item without extraPaths.',
      },
    ];
  });
}

/**
 * The item's words in output time, clamped to the reel's end. An estimate of the drawn window:
 * unlike the schedule (broll-schedule.ts) it ignores the hook shift, which starts a covering
 * layout later, and the back-to-back hold, which draws it until the next B-roll starts.
 */
function windowLengthMs(item: BrollItem, timeline: Timeline): number | undefined {
  const full = resolveAnchor(timeline, item.anchor);
  if (full === undefined) return undefined;
  return Math.min(full.endMs, timeline.durationMs) - full.startMs;
}

/** A B-roll entry sound within 300 ms of a plan SFX is heard as one muddy hit. */
function stackedSounds(plan: EditPlan, sounds: readonly IndexedSound[]): PlanIssue[] {
  const planned = plan.audio.sfx ?? [];
  const items = plan.broll ?? [];
  return sounds.flatMap(({ sfx, index }) => {
    const near = planned.find((other) => Math.abs(other.atMs - sfx.atMs) <= SOUND_STACK_MS);
    if (near === undefined) return [];
    return [
      {
        severity: 'warning',
        code: 'BROLL_SOUND_STACKED',
        path: `broll[${String(index)}].sound`,
        message: `B-roll "${items[index]?.id ?? ''}" plays its sound within ${String(SOUND_STACK_MS)} ms of your sound effect "${near.id}", so they stack.`,
        hint: 'Move the sound effect, or set this B-roll sound to "none".',
      },
    ];
  });
}

export function createValidateBroll(deps: { styles: StyleSource }): ValidateBroll {
  const brollSounds = createIndexedBrollSounds(deps);
  return async (plan, analysis, media) => {
    const items = plan.broll ?? [];
    if (items.length === 0) return [];
    const files = await deps.styles.readStyle(plan.style.id);
    // A style that cannot be read is reported by the style checks.
    if (!files.ok) return [];
    const style = files.value.broll ?? BROLL_STYLE_DEFAULTS;
    const design = designSizeOf(files.value.template, canvasSize('9:16'));
    const places = plan.canvases.map((canvas: Canvas) => ({
      layout: frameLayout(canvasSize(canvas), design),
      canvas,
      style,
    }));
    const timeline = buildTimeline(plan, analysis);
    const perItem = items.flatMap((item, at) => {
      const found = Object.hasOwn(media, item.id) ? media[item.id] : undefined;
      const fileIssues =
        found === undefined
          ? []
          : mediaIssues({ item, at, media: found, places }, windowLengthMs(item, timeline));
      return [
        ...unknownTransition(item, at, style),
        ...splitTransition(item, at, plan),
        ...fileIssues,
        ...runVideos(item, at, media),
      ];
    });
    const defaults = files.value.broll === undefined ? [styleDefaults(plan.style.id)] : [];
    const sounds = await brollSounds(plan, analysis);
    const stacked = sounds.ok ? stackedSounds(plan, sounds.value) : [];
    return [...defaults, ...perItem, ...splitFallbacks(plan), ...stacked];
  };
}
