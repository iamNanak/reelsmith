import type { Cadence } from './director-cadence.js';
import type { DirectorLine } from './director-lines.js';
import type { BeatIdea, DirectorBeat } from './director-types.js';

/** A cue's entrance (about 370 ms) and exit, kept clear of a split or cover (as broll-fit.ts). */
const CUE_CLEAR_MS = 600;
/** viz motion: a visual enters 200 ms before its first word and holds 800 ms after its last. */
const LEAD_MS = 200;
const HOLD_MS = 800;
/** Templates that also work as a small overlay when a cover would crowd another cover. */
const OVERLAY_TOO = new Set(['stat-counter', 'key-word', 'short-list']);

export interface ScheduleInput {
  readonly lines: readonly DirectorLine[];
  /** Ideas per line id, best first. */
  readonly ideas: ReadonlyMap<string, readonly BeatIdea[]>;
  /** Output start and end of a transcript word; undefined for cut words. */
  readonly wordAt: (i: number) => { readonly startMs: number; readonly endMs: number } | undefined;
  readonly durationMs: number;
  readonly cadence: Cadence;
  /** Featured cue words, which a split or an overlay (it may become a split) would hide. */
  readonly cues?: readonly { readonly startWord: number; readonly endWord: number }[];
}

interface Scene {
  readonly lineId: string;
  readonly idea: BeatIdea;
  readonly fromMs: number;
  readonly toMs: number;
}

/** When the idea is on screen, in output ms. */
export function ideaWindow(input: ScheduleInput, idea: Pick<BeatIdea, 'startWord' | 'endWord'>) {
  const from = input.wordAt(idea.startWord)?.startMs ?? 0;
  const to = input.wordAt(idea.endWord)?.endMs ?? from;
  return {
    fromMs: Math.max(0, from - LEAD_MS),
    toMs: Math.min(input.durationMs, to + HOLD_MS),
  };
}

/** A scene cut to the cadence: shortened from its end, or a cover run on into the next words. */
function fitLength(input: ScheduleInput, idea: BeatIdea): BeatIdea {
  const cover = idea.treatment === 'cover';
  // A split is a full half of the frame: it may run as long as a cover.
  const max = idea.treatment === 'overlay' ? input.cadence.overlayMaxMs : input.cadence.coverMaxMs;
  let end = idea.endWord;
  const len = (e: number) => {
    const w = ideaWindow(input, { startWord: idea.startWord, endWord: e });
    return w.toMs - w.fromMs;
  };
  while (end > idea.startWord && len(end) > max) end -= 1;
  const closeMs = closeStart(input);
  for (let k = 0; cover && k < 12 && len(end) < input.cadence.coverMinMs; k++) {
    const next = input.wordAt(end + 1);
    if (next === undefined || next.startMs >= closeMs) break;
    end += 1;
  }
  return end === idea.endWord ? idea : { ...idea, endWord: end };
}

/** Where the closing line starts: no scene runs into it. */
function closeStart(input: ScheduleInput): number {
  const last = input.lines.at(-1);
  const end = input.durationMs - input.cadence.closeMs / 2;
  return last !== undefined && input.lines.length > 2 ? Math.min(last.startMs, end) : end;
}

function asOverlay(idea: BeatIdea): BeatIdea | undefined {
  if (!OVERLAY_TOO.has(idea.template)) return undefined;
  return {
    ...idea,
    treatment: 'overlay',
    layout: 'lower-plate',
    why: `${idea.why} (overlay: a cover is close by)`,
  };
}

function gapBetween(a: { fromMs: number; toMs: number }, b: { fromMs: number; toMs: number }) {
  return Math.max(a.fromMs, b.fromMs) - Math.min(a.toMs, b.toMs);
}

/**
 * True when the scene's words are its own and covers keep apart; two scenes closer than a real
 * beat of speaker are joined later (iart.ai: let scenes meet, a sliver of face reads as a flicker).
 */
function fits(scene: Scene, taken: readonly Scene[], input: ScheduleInput): boolean {
  const { cadence } = input;
  if (taken.length >= cadence.maxScenes) return false;
  if (scene.idea.treatment === 'cover' && !coverFits(input, taken, scene)) return false;
  if (hidesCue(input, scene)) return false;
  return taken.every((other) => {
    const words =
      scene.idea.startWord <= other.idea.endWord && other.idea.startWord <= scene.idea.endWord;
    if (words) return false;
    const covers = scene.idea.treatment === 'cover' && other.idea.treatment === 'cover';
    return !covers || gapBetween(scene, other) >= cadence.minSpeakerMs * 2;
  });
}

/**
 * True when a split would hide a featured cue (CUE_IN_SPLIT): a split, or an overlay, which
 * render turns into a split when there is no room beside the face. A cover is the moment
 * itself and may run over a cue (render reports no CUE_IN_SPLIT for it).
 */
function hidesCue(input: ScheduleInput, scene: Scene): boolean {
  if (scene.idea.treatment === 'cover') return false;
  return (input.cues ?? []).some((cue) => {
    const from = input.wordAt(cue.startWord)?.startMs;
    const to = input.wordAt(cue.endWord)?.endMs;
    if (from === undefined || to === undefined) return false;
    return scene.fromMs < to + CUE_CLEAR_MS && from - CUE_CLEAR_MS < scene.toMs;
  });
}

const coverMs = (scenes: readonly Scene[]) =>
  covered(scenes.filter((x) => x.idea.treatment === 'cover'));

/** The covers, `extra` included, stay within the cadence's share of the reel. */
function coverFits(input: ScheduleInput, taken: readonly Scene[], extra: Scene): boolean {
  const others = taken.filter((x) => x.lineId !== extra.lineId);
  return coverMs([...others, extra]) <= input.cadence.maxCoverShare * input.durationMs;
}

/** The last word before `i` that is still in the reel. */
function wordBefore(input: ScheduleInput, i: number): number | undefined {
  for (let k = i - 1; k >= 0 && k > i - 50; k--) if (input.wordAt(k) !== undefined) return k;
  return undefined;
}

/** Scenes closer than a real beat of speaker meet: the earlier runs on to the later one. */
function joinClose(input: ScheduleInput, scenes: Scene[]): Scene[] {
  const sorted = [...scenes].sort((a, b) => a.fromMs - b.fromMs);
  const out = [...sorted];
  sorted.forEach((scene, k) => {
    const next = sorted[k + 1];
    if (next === undefined || gapBetween(scene, next) >= input.cadence.minSpeakerMs) return;
    const end = wordBefore(input, next.idea.startWord);
    if (end === undefined || end <= scene.idea.endWord) return;
    const idea = { ...scene.idea, endWord: end };
    const joined = { ...scene, idea, ...ideaWindow(input, idea) };
    const roomy = idea.treatment !== 'cover' || coverFits(input, out, joined);
    if (roomy && !hidesCue(input, joined)) out[k] = joined;
  });
  return out;
}

function sceneFor(input: ScheduleInput, lineId: string, idea: BeatIdea): Scene {
  const fitted = fitLength(input, idea);
  return { lineId, idea: fitted, ...ideaWindow(input, fitted) };
}

/** The first idea of the line that fits, a cover turned overlay when only that fits. */
function tryLine(
  input: ScheduleInput,
  line: DirectorLine,
  ctx: { taken: Scene[]; minScore: number },
) {
  for (const idea of input.ideas.get(line.id) ?? []) {
    if (idea.score < ctx.minScore) continue;
    const options = [idea, asOverlay(idea)].filter((x): x is BeatIdea => x !== undefined);
    for (const option of options) {
      const scene = sceneFor(input, line.id, option);
      if (fits(scene, ctx.taken, input)) return scene;
    }
  }
  return undefined;
}

/** Lines the director may cover: not the hook, not the closing line (or the last closeMs). */
function openLines(input: ScheduleInput): DirectorLine[] {
  const { hookMs, closeMs } = input.cadence;
  const last = input.lines.at(-1);
  return input.lines.filter(
    (line) =>
      line.startMs >= hookMs &&
      line.endMs <= input.durationMs - closeMs / 2 &&
      !(line === last && input.lines.length > 2),
  );
}

const covered = (scenes: readonly Scene[]) => scenes.reduce((n, x) => n + x.toMs - x.fromMs, 0);

function bestScore(input: ScheduleInput, line: DirectorLine): number {
  return input.ideas.get(line.id)?.[0]?.score ?? 0;
}

/** The opening line's sandwich, the one scene allowed in the hook (the speaker stays in view). */
function openerScene(input: ScheduleInput): Scene | undefined {
  const first = input.lines[0];
  if (!input.cadence.openerSandwich) return undefined;
  if (first === undefined || first.startMs >= input.cadence.hookMs) return undefined;
  const idea = (input.ideas.get(first.id) ?? []).find((x) => x.broll?.layout === 'sandwich');
  if (idea === undefined || input.cadence.maxScenes < 1) return undefined;
  return { lineId: first.id, idea, ...ideaWindow(input, idea) };
}

/** Strongest lines first until the cadence's coverage is reached. */
function mainPass(input: ScheduleInput, lines: readonly DirectorLine[], opener: Scene[]): Scene[] {
  const taken: Scene[] = [...opener];
  const order = [...lines].sort(
    (a, b) => bestScore(input, b) - bestScore(input, a) || a.startMs - b.startMs,
  );
  for (const line of order) {
    if (covered(taken) >= input.cadence.coverage * input.durationMs) break;
    const scene = tryLine(input, line, { taken, minScore: 2 });
    if (scene !== undefined) taken.push(scene);
  }
  return taken;
}

/** The longest speaker-only stretch, in output ms, given the scenes taken so far. */
function longestGap(input: ScheduleInput, taken: readonly Scene[]) {
  const edges = [...taken].sort((x, y) => x.fromMs - y.fromMs);
  let at = 0;
  let best = { fromMs: 0, toMs: 0 };
  for (const edge of [...edges, { fromMs: input.durationMs, toMs: input.durationMs }]) {
    if (edge.fromMs - at > best.toMs - best.fromMs) best = { fromMs: at, toMs: edge.fromMs };
    at = Math.max(at, edge.toMs);
  }
  return best;
}

/** Long speaker-only stretches, longest first, get the strongest overlay or cover inside them. */
function fillPass(input: ScheduleInput, lines: readonly DirectorLine[], taken: Scene[]) {
  for (let round = 0; round < 12 && taken.length < input.cadence.maxScenes; round++) {
    const gap = longestGap(input, taken);
    if (gap.toMs - gap.fromMs <= input.cadence.maxSpeakerMs) return;
    const inside = lines
      .filter(
        (l) =>
          l.startMs >= gap.fromMs && l.endMs <= gap.toMs && !taken.some((x) => x.lineId === l.id),
      )
      .sort((a, b) => bestScore(input, b) - bestScore(input, a));
    const scene = inside
      .map((l) => tryLine(input, l, { taken, minScore: 1 }))
      .find((x) => x !== undefined);
    if (scene === undefined) return;
    taken.push({
      ...scene,
      idea: { ...scene.idea, why: `${scene.idea.why}; breaks a long speaker stretch` },
    });
  }
}

function speakerWhy(input: ScheduleInput, line: DirectorLine, open: ReadonlySet<string>): string {
  if (line.startMs < input.cadence.hookMs) return 'the opening: the viewer meets the person first';
  if (!open.has(line.id)) return 'the close: end on the person (call to action)';
  if ((input.ideas.get(line.id) ?? []).length === 0)
    return 'nothing in the line to show without guessing: the speaker carries it';
  return 'kept on the speaker for rhythm (coverage reached, or too close to another scene)';
}

function beatOf(
  input: ScheduleInput,
  line: DirectorLine,
  ctx: { scenes: readonly Scene[]; open: ReadonlySet<string> },
): DirectorBeat {
  const base = {
    id: line.id,
    startWord: line.startWord,
    endWord: line.endWord,
    startMs: line.startMs,
    endMs: line.endMs,
    text: line.text,
  };
  const own = ctx.scenes.find((x) => x.lineId === line.id);
  const rest = (input.ideas.get(line.id) ?? []).filter(
    (x) => x.template !== own?.idea.template || x.startWord !== own.idea.startWord,
  );
  // The opener's sandwich stays offered after the usual three, which keep their numbers.
  const isSandwich = (x: BeatIdea) => x.broll?.layout === 'sandwich';
  const others = [...rest.filter((x) => !isSandwich(x)).slice(0, 3), ...rest.filter(isSandwich)];
  const alts = others.length === 0 ? {} : { alternatives: others };
  if (own !== undefined)
    return { ...base, treatment: own.idea.treatment, idea: own.idea, why: own.idea.why, ...alts };
  const runOn = ctx.scenes.find(
    (x) => x.idea.startWord < line.startWord && x.idea.endWord >= line.startWord,
  );
  if (runOn !== undefined)
    return { ...base, treatment: runOn.idea.treatment, why: `continues ${runOn.lineId}` };
  return { ...base, treatment: 'speaker', why: speakerWhy(input, line, ctx.open), ...alts };
}

/**
 * Picks a treatment per line: strongest ideas first (receipts, lists, numbers, names, things)
 * while coverage allows and every scene keeps a real beat of speaker from the next, covers
 * never back to back; then a key-word or number overlay in any speaker stretch that runs long.
 */
export function scheduleBeats(input: ScheduleInput): DirectorBeat[] {
  const lines = openLines(input);
  const opener = openerScene(input);
  const picked = mainPass(input, lines, opener === undefined ? [] : [opener]);
  fillPass(input, lines, picked);
  const scenes = joinClose(input, picked);
  const open = new Set(lines.map((l) => l.id));
  return input.lines.map((line) => beatOf(input, line, { scenes, open }));
}
