import { toOutputMs, type CameraMove, type Sfx } from '@reelsmith/schema';
import { onBeat } from './auto-motion-beats.js';
import { keptTranscript } from './auto-motion-camera.js';
import type { MotionContext } from './auto-motion-profile.js';
import {
  fileOf,
  soundKit,
  variantsFor,
  VariantRotation,
  type SoundKit,
  type SoundOption,
} from './auto-motion-sound-pick.js';

/*
 * Sound effects the Ghost Editor way: on the hook card, camera hits, featured cards and B-roll,
 * never on a cut (cuts stay dry), never starting on a spoken word's onset unless the hit IS the
 * emphasis on that word, 6–12 a minute, and no file twice in a row. Levels are encode's job.
 */

type HitKind = 'hook' | 'hit' | 'punch' | 'featured' | 'visual' | 'punch-in' | 'zoom';

/** What each moment sounds like; the order is the priority when the reel has too many. */
const HIT_SOUND: Readonly<Record<HitKind, string>> = {
  hook: 'whoosh',
  hit: 'impact',
  featured: 'whoosh',
  punch: 'pop',
  visual: 'swoosh',
  'punch-in': 'swoosh',
  zoom: 'swoosh',
};
/** These land on the word they stress, so they may start on its onset. */
const EMPHASIS = new Set<HitKind>(['hook', 'hit', 'punch', 'featured', 'punch-in']);
/** Only from normal up: subtle keeps to the hook, camera hits and punch-ins. */
const BUSY = new Set<HitKind>(['punch', 'featured', 'visual', 'zoom']);
/** A sound's start or peak this close to a cut sits on it. */
const CUT_CLEAR_MS = 150;
/** A sound starting this close to a word's onset sits on top of it. */
const ONSET_CLEAR_MS = 80;
/** A non-emphasis sound may move this much earlier to clear a word's onset. */
const EARLIER_MS = [0, 150, 250] as const;

interface Hit {
  readonly kind: HitKind;
  /** Source ms the sound's peak lands on. */
  readonly momentMs: number;
}

interface Placed extends Hit {
  readonly outputMs: number;
}

function hookHits(ctx: MotionContext): Hit[] {
  const hook = ctx.plan.style.slots['hook'];
  const first = ctx.timeline.segments[0];
  if (typeof hook !== 'object' || hook === null || first === undefined) return [];
  return [{ kind: 'hook', momentMs: first.sourceStartMs }];
}

/** Every camera move is a moment: accents (hit, punch), punch-ins and zooms. */
function moveHits(moves: readonly CameraMove[]): Hit[] {
  return moves.map((move) => ({ kind: move.kind, momentMs: move.range.startMs }));
}

/** The first kept word of each featured cue and each visual, on the nearest beat. */
function anchorHits(ctx: MotionContext): Hit[] {
  const words = keptTranscript(ctx);
  const onset = (from: number, to: number) =>
    words.find((w) => w.i >= from && w.i <= to)?.range.startMs;
  const cues = ctx.plan.style.slots['featured'];
  const featured = (Array.isArray(cues) ? cues : []).map(
    (cue: { anchor?: { startWord?: unknown; endWord?: unknown } }) => ({
      kind: 'featured' as const,
      at: onset(
        Number(cue.anchor?.startWord),
        Number(cue.anchor?.endWord ?? cue.anchor?.startWord),
      ),
    }),
  );
  const visuals = (ctx.plan.visuals ?? []).map((v) => ({
    kind: 'visual' as const,
    at: onset(v.anchor.startWord, v.anchor.endWord),
  }));
  return [...featured, ...visuals].flatMap(({ kind, at }) =>
    at === undefined ? [] : [{ kind, momentMs: onBeat(at, ctx.grid) }],
  );
}

/** Output ms of the moment when the sound, starting `leadMs` before it, fits the rules. */
function fits(ctx: MotionContext, hit: Hit, leadMs: number): number | undefined {
  const out = toOutputMs(ctx.timeline, hit.momentMs);
  const start = toOutputMs(ctx.timeline, hit.momentMs - leadMs);
  if (out === undefined || start === undefined || Math.abs(out - start - leadMs) > 1) {
    return undefined;
  }
  const cuts = ctx.timeline.segments.slice(1).map((s) => s.outputStartMs);
  const onCut = cuts.some((c) => c > start - CUT_CLEAR_MS && c < out + CUT_CLEAR_MS);
  if (onCut) return undefined;
  if (EMPHASIS.has(hit.kind)) return out;
  const onsets = ctx.timeline.words.map((w) => w.output.startMs);
  const onWord = onsets.some((o) => [start, out].some((t) => Math.abs(o - t) < ONSET_CLEAR_MS));
  return onWord ? undefined : out;
}

/** The hit as placed, moved earlier if it is not an emphasis and sits on a word. */
function place(ctx: MotionContext, hit: Hit, leadMs: number): Placed | undefined {
  const shifts = EMPHASIS.has(hit.kind) ? [0] : EARLIER_MS;
  for (const shift of shifts) {
    const moved = { ...hit, momentMs: hit.momentMs - shift };
    const outputMs = fits(ctx, moved, hit.kind === 'hook' ? 0 : leadMs);
    if (outputMs !== undefined) return { ...moved, outputMs };
  }
  return undefined;
}

const leadOf = (sound: SoundOption | undefined): number => sound?.peakAtMs ?? 0;

/** Slots a minute kept from whooshes, so a card-heavy reel is not all whoosh. */
const VARIETY_PER_MINUTE = 2;
/** Of those, slots a minute kept from impacts too: a light pop or swoosh. */
const LIGHT_PER_MINUTE = 1;
const LIGHT = new Set(['pop', 'swoosh']);
const isWhoosh = (hit: Hit): boolean => HIT_SOUND[hit.kind] === 'whoosh';
const isLight = (hit: Hit): boolean => LIGHT.has(HIT_SOUND[hit.kind]);

/** How many whooshes, and whooshes plus impacts, the pass may add before the kept slots. */
function rooms(ctx: MotionContext, sounds: readonly SoundOption[], own: readonly Sfx[]) {
  const minutes = ctx.timeline.durationMs / 60_000;
  const total = Math.floor(ctx.profile.sfxPerMinute * minutes);
  const category = (s: Sfx) => sounds.find((o) => o.id === fileOf(s.trackId, sounds))?.category;
  const ownWhooshes = own.filter((s) => category(s) === 'whoosh').length;
  const ownHeavy = own.filter((s) => !LIGHT.has(category(s) ?? 'pop')).length;
  return {
    whoosh: total - Math.ceil(VARIETY_PER_MINUTE * minutes) - ownWhooshes,
    heavy: total - Math.ceil(LIGHT_PER_MINUTE * minutes) - ownHeavy,
  };
}

interface Pass {
  readonly ctx: MotionContext;
  readonly kit: SoundKit;
  /** Output ms already sounding; each pick is added. */
  readonly taken: number[];
}

/** The hits placed in order, spaced from what is taken, skipping those `full` refuses. */
function takeHits(
  pass: Pass,
  hits: readonly Hit[],
  full: (hit: Hit, picked: readonly Placed[]) => boolean,
): Placed[] {
  const { ctx, kit, taken } = pass;
  const picked: Placed[] = [];
  for (const hit of hits) {
    if (full(hit, picked)) continue;
    const placed = place(ctx, hit, leadOf(variantsFor(kit, HIT_SOUND[hit.kind])[0]));
    if (placed === undefined) continue;
    if (taken.some((ms) => Math.abs(ms - placed.outputMs) < ctx.profile.sfxGapMs)) continue;
    picked.push(placed);
    taken.push(placed.outputMs);
  }
  return picked;
}

/**
 * Hits in priority order, spaced out, within the reel's per-minute budget. Whooshes (hook and
 * featured cards) first leave 2 slots a minute free, and impacts 1 of those for a light pop or
 * swoosh; slots nothing else used go back to whooshes and impacts.
 */
function chooseHits(
  ctx: MotionContext,
  sounds: readonly SoundOption[],
  moves: readonly CameraMove[],
): Placed[] {
  const { profile, timeline } = ctx;
  const kit = soundKit(sounds);
  const own = (ctx.plan.audio.sfx ?? []).filter((s) => toOutputMs(timeline, s.atMs) !== undefined);
  const taken = own.flatMap((s) => toOutputMs(timeline, s.atMs) ?? []);
  const budget = Math.floor((profile.sfxPerMinute * timeline.durationMs) / 60_000) - taken.length;
  const room = rooms(ctx, sounds, own);
  const hits = [...hookHits(ctx), ...moveHits(moves), ...anchorHits(ctx)]
    .filter((hit) => profile.featuredSfx || !BUSY.has(hit.kind))
    .filter((hit) => variantsFor(kit, HIT_SOUND[hit.kind]).length > 0)
    .sort((a, b) => priority(a) - priority(b) || a.momentMs - b.momentMs);
  const pass = { ctx, kit, taken };
  const first = takeHits(pass, hits, (hit, picked) => {
    const whooshes = picked.filter(isWhoosh).length;
    const heavy = picked.filter((p) => !isLight(p)).length;
    if (picked.length >= budget || (isWhoosh(hit) && whooshes >= room.whoosh)) return true;
    return !isLight(hit) && heavy >= room.heavy;
  });
  const used = new Set(first.map((p) => p.momentMs));
  const rest = hits.filter((h) => !isLight(h) && !used.has(h.momentMs));
  const more = takeHits(pass, rest, (_, p) => first.length + p.length >= budget);
  return [...first, ...more].sort((a, b) => a.momentMs - b.momentMs);
}

const KINDS = Object.keys(HIT_SOUND) as HitKind[];
const priority = (hit: Hit): number => KINDS.indexOf(hit.kind);

/**
 * The pass's sound effects for the reel's camera moves (`moves`: the user's and the pass's own),
 * each a kit variant in turn, starting its peak-lead before its moment.
 */
export function autoSfx(
  ctx: MotionContext,
  sounds: readonly SoundOption[],
  moves: readonly CameraMove[],
): Sfx[] {
  const kit = soundKit(sounds);
  const rotation = new VariantRotation(kit);
  const own = ctx.plan.audio.sfx ?? [];
  const out: Sfx[] = [];
  for (const hit of chooseHits(ctx, sounds, moves)) {
    const before = [...own, ...out].filter((s) => s.atMs < hit.momentMs).at(-1);
    const previous = before === undefined ? undefined : fileOf(before.trackId, sounds);
    const sound = rotation.pick(HIT_SOUND[hit.kind], previous);
    const lead = hit.kind === 'hook' ? 0 : leadOf(sound);
    if (sound === undefined || fits(ctx, hit, lead) === undefined) continue;
    const atMs = Math.round(hit.momentMs - lead);
    out.push({ id: 'auto', trackId: sound.id, atMs, gainDb: ctx.profile.sfxGainDb });
  }
  return out;
}
