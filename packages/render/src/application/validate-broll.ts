import {
  BROLL_MAX_UPSCALE,
  brollSources,
  canvasSize,
  closestKey,
  splitRow,
  type Analysis,
  type BrollItem,
  type Canvas,
  type EditPlan,
  type PlanIssue,
} from '@reelsmith/schema';
import { enlargement } from '../domain/broll-layout.js';
import { SOUND_STACK_MS, type IndexedSound } from '../domain/broll-sounds.js';
import type { BrollMedia, BrollMediaMap } from '../domain/broll-media.js';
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

function mediaIssues(check: MediaCheck): PlanIssue[] {
  const { item, at, media } = check;
  const path = `broll[${String(at)}]`;
  if (media.kind === 'video') {
    return [
      {
        severity: 'error',
        code: 'BROLL_VIDEO_NOT_YET',
        path: `${path}.path`,
        message: `B-roll "${item.id}" is a video clip; this version draws pictures only.`,
        hint: 'Use a picture for now; video B-roll is coming.',
      },
    ];
  }
  const ignored: PlanIssue[] =
    item.trimStartMs === undefined
      ? []
      : [
          {
            severity: 'warning',
            code: 'BROLL_IGNORED_FIELD',
            path: `${path}.trimStartMs`,
            message: `B-roll "${item.id}" is a picture, so trimStartMs is ignored.`,
            hint: 'Remove trimStartMs; it is for video clips.',
          },
        ];
  return [...ignored, ...lowRes(check)];
}

/** Run pictures past the first: a video there is not drawn yet either. */
function extraVideos(item: BrollItem, at: number, media: BrollMediaMap): PlanIssue[] {
  return brollSources(item)
    .slice(1)
    .flatMap((source, n) => {
      const found = Object.hasOwn(media, source.key) ? media[source.key] : undefined;
      if (found?.kind !== 'video') return [];
      return [
        {
          severity: 'error' as const,
          code: 'BROLL_VIDEO_NOT_YET',
          path: `broll[${String(at)}].extraPaths[${String(n)}]`,
          message: `B-roll "${item.id}" picture ${String(n + 2)} is a video clip; this version draws pictures only.`,
          hint: 'Use pictures for now (a still from the clip works); video B-roll is coming.',
        },
      ];
    });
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
    const perItem = items.flatMap((item, at) => {
      const found = Object.hasOwn(media, item.id) ? media[item.id] : undefined;
      const fileIssues = found === undefined ? [] : mediaIssues({ item, at, media: found, places });
      return [
        ...unknownTransition(item, at, style),
        ...splitTransition(item, at, plan),
        ...fileIssues,
        ...extraVideos(item, at, media),
      ];
    });
    const defaults = files.value.broll === undefined ? [styleDefaults(plan.style.id)] : [];
    const sounds = await brollSounds(plan, analysis);
    const stacked = sounds.ok ? stackedSounds(plan, sounds.value) : [];
    return [...defaults, ...perItem, ...splitFallbacks(plan), ...stacked];
  };
}
