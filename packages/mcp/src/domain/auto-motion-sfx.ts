import { toOutputMs, type Sfx } from '@reelsmith/schema';
import type { MotionContext } from './auto-motion-profile.js';
import { keptTranscript } from './auto-motion-camera.js';

/** The bundled whoosh swells to its peak 350 ms in, so it starts that much before the moment. */
const WHOOSH_PEAK_MS = 350;
/** A cut that removes less than this is a breath, not a hard cut worth a sound. */
const HARD_CUT_MS = 700;
const SOUND = 'whoosh';

interface Moment {
  /** Source ms the sound starts at; it is always kept. */
  readonly atMs: number;
  readonly outputMs: number;
}

/** The sound start for a moment: its peak on the moment when that is kept, else at it. */
function momentAt(ctx: MotionContext, peakMs: number): Moment | undefined {
  for (const atMs of [peakMs - WHOOSH_PEAK_MS, peakMs]) {
    const outputMs = atMs < 0 ? undefined : toOutputMs(ctx.timeline, atMs);
    if (outputMs !== undefined) return { atMs, outputMs };
  }
  return undefined;
}

function hookMoment(ctx: MotionContext): Moment[] {
  const hook = ctx.plan.style.slots['hook'];
  const first = ctx.timeline.segments[0];
  if (typeof hook !== 'object' || hook === null || first === undefined) return [];
  return [{ atMs: first.sourceStartMs, outputMs: 0 }];
}

/** Each removed stretch long enough to read as a hard cut, the whoosh peaking on the cut. */
function cutMoments(ctx: MotionContext): Moment[] {
  return ctx.timeline.segments.flatMap((segment, k): Moment[] => {
    const next = ctx.timeline.segments[k + 1];
    if (next === undefined || next.sourceStartMs - segment.sourceEndMs < HARD_CUT_MS) return [];
    const moment = momentAt(ctx, segment.sourceEndMs);
    return moment === undefined ? [] : [moment];
  });
}

/** The first kept word of each featured cue: the card's entrance. */
function featuredMoments(ctx: MotionContext): Moment[] {
  const cues = ctx.plan.style.slots['featured'];
  if (!ctx.profile.featuredSfx || !Array.isArray(cues)) return [];
  const words = keptTranscript(ctx);
  return cues.flatMap((cue: { anchor?: { startWord?: unknown; endWord?: unknown } }) => {
    const from = Number(cue.anchor?.startWord);
    const to = Number(cue.anchor?.endWord ?? from);
    const word = words.find((w) => w.i >= from && w.i <= to);
    const moment = word === undefined ? undefined : momentAt(ctx, word.range.startMs);
    return moment === undefined ? [] : [moment];
  });
}

/**
 * Whooshes on the hook card, on hard cuts and (normal, punchy) on featured cards, in that
 * order of priority, kept apart in the reel and away from the user's own sound effects.
 */
export function autoSfx(ctx: MotionContext, sounds: readonly string[]): Sfx[] {
  if (!sounds.includes(SOUND)) return [];
  const taken = (ctx.plan.audio.sfx ?? []).flatMap(
    (sound) => toOutputMs(ctx.timeline, sound.atMs) ?? [],
  );
  const picked: Moment[] = [];
  for (const moment of [...hookMoment(ctx), ...cutMoments(ctx), ...featuredMoments(ctx)]) {
    if (taken.some((ms) => Math.abs(ms - moment.outputMs) < ctx.profile.sfxGapMs)) continue;
    picked.push(moment);
    taken.push(moment.outputMs);
  }
  return picked
    .sort((a, b) => a.atMs - b.atMs)
    .map((moment) => ({
      id: 'auto',
      trackId: SOUND,
      atMs: Math.round(moment.atMs),
      gainDb: ctx.profile.sfxGainDb,
    }));
}
