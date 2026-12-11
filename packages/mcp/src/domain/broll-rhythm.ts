/*
 * Rhythm and anchor checks for a B-roll plan, ported from the `--check` pass of
 * talking-head-b-roll's scripts/render.mjs (https://github.com/iart-ai/b-roll-skills).
 * Copyright (c) 2026 iart.ai. MIT License.
 * Modified by Reelsmith: milliseconds, typed issues, reel cadence from director-cadence.ts,
 * and split scenes (the speaker stays in view) counted with overlays.
 */
import type { Cadence } from './director-cadence.js';

/** A stretch of the reel under B-roll, in output ms. */
export interface RhythmScene {
  readonly kind: 'overlay' | 'split' | 'cover' | 'stage';
  readonly fromMs: number;
  readonly toMs: number;
  /** Where the speech it belongs to starts and ends (the graphic may lead it). */
  readonly speechFromMs?: number;
  readonly speechToMs?: number;
  readonly label: string;
  /** The opening split: the speaker stays in view, so it may open the reel. */
  readonly opener?: boolean;
}

export interface RhythmWord {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

export interface RhythmIssue {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
}

interface Stretch {
  readonly kind: RhythmScene['kind'] | 'speaker';
  readonly fromMs: number;
  readonly toMs: number;
  readonly label: string;
}

const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const span = (x: { fromMs: number; toMs: number }) => `${s(x.fromMs)}–${s(x.toMs)}`;

function planProblems(scenes: readonly RhythmScene[], durationMs: number): RhythmIssue[] {
  const out: RhythmIssue[] = [];
  scenes.forEach((scene, i) => {
    const at = `${scene.label} (${span(scene)})`;
    if (scene.toMs <= scene.fromMs) out.push(error('SCENE_EMPTY', `${at} ends before it starts`));
    if (scene.fromMs < 0 || scene.toMs > durationMs + 10)
      out.push(error('SCENE_OUTSIDE', `${at} runs outside the reel (0–${s(durationMs)})`));
    const prev = scenes[i - 1];
    if (prev !== undefined && scene.fromMs < prev.toMs - 1)
      out.push(error('SCENES_OVERLAP', `${prev.label} and ${scene.label} overlap`));
  });
  return out;
}

function error(code: string, message: string): RhythmIssue {
  return { severity: 'error', code, message };
}

function warning(code: string, message: string): RhythmIssue {
  return { severity: 'warning', code, message };
}

/** A scene edge inside a word reads as a mistake: it belongs in the gap before or after. */
function anchorProblems(scenes: readonly RhythmScene[], words: readonly RhythmWord[]) {
  const out: RhythmIssue[] = [];
  for (const scene of scenes) {
    for (const edge of [scene.speechFromMs, scene.speechToMs]) {
      if (edge === undefined) continue;
      const inside = words.find((w) => edge > w.startMs + 50 && edge < w.endMs - 50);
      if (inside === undefined) continue;
      out.push(
        error(
          'ANCHOR_INSIDE_WORD',
          `${scene.label} changes at ${s(edge)}, inside the word "${inside.text}" (${s(inside.startMs)}–${s(inside.endMs)}): move it to the gap before or after it`,
        ),
      );
    }
  }
  return out;
}

function stretchesOf(scenes: readonly RhythmScene[], durationMs: number): Stretch[] {
  const out: Stretch[] = [];
  let at = 0;
  for (const scene of scenes) {
    if (scene.fromMs > at + 10)
      out.push({ kind: 'speaker', fromMs: at, toMs: scene.fromMs, label: 'speaker' });
    out.push(scene);
    at = Math.max(at, scene.toMs);
  }
  if (at < durationMs - 10)
    out.push({ kind: 'speaker', fromMs: at, toMs: durationMs, label: 'speaker' });
  return out;
}

interface StretchAt {
  readonly st: Stretch;
  readonly next: Stretch | undefined;
  /** Neither the first nor the last stretch. */
  readonly inner: boolean;
  /** The reel already has the cadence's most scenes: a long speaker stretch must stand. */
  readonly atSceneCap: boolean;
}

function speakerWarnings({ st, inner, atSceneCap }: StretchAt, cadence: Cadence): RhythmIssue[] {
  const len = st.toMs - st.fromMs;
  const out: RhythmIssue[] = [];
  if (inner && len < cadence.minSpeakerMs)
    out.push(
      warning(
        'SPEAKER_FLICKER',
        `only ${s(len)} of the speaker between scenes (${span(st)}): let the scenes meet, or give the speaker a real beat`,
      ),
    );
  if (len > cadence.maxSpeakerMs && !atSceneCap)
    out.push(
      warning(
        'SPEAKER_TOO_LONG',
        `${s(len)} of only the speaker (${span(st)}): break it with an overlay or a cover`,
      ),
    );
  return out;
}

function coverWarnings({ st, next }: StretchAt, cadence: Cadence): RhythmIssue[] {
  const len = st.toMs - st.fromMs;
  const out: RhythmIssue[] = [];
  if (len < cadence.coverMinMs || len > cadence.coverMaxMs)
    out.push(
      warning(
        'COVER_LENGTH',
        `${st.label} (${span(st)}) lasts ${s(len)}: a cover runs about ${s(cadence.coverMinMs)}–${s(cadence.coverMaxMs)}`,
      ),
    );
  if (next?.kind === 'cover' && cadence.stages !== true)
    out.push(
      warning(
        'COVERS_BACK_TO_BACK',
        `${st.label} and ${next.label} run back to back: return to the speaker between them`,
      ),
    );
  return out;
}

function stretchWarnings(at: StretchAt, cadence: Cadence): RhythmIssue[] {
  if (at.st.kind === 'speaker') return speakerWarnings(at, cadence);
  return at.st.kind === 'cover' ? coverWarnings(at, cadence) : [];
}

/** An opener split, or a documentary's hook split, keeps the speaker in its lower half. */
function opensOnSplit(first: RhythmScene, cadence: Cadence): boolean {
  return first.opener === true || (cadence.stages === true && first.kind === 'split');
}

/**
 * Problems (errors) and rhythm warnings for scenes in time order: open and close on the
 * speaker, no long speaker-only stretch, covers about 3–7 s and never back to back, no
 * sliver of speaker between scenes, every speech anchor between words. A warning can
 * stand when there is a reason; say it.
 */
export function rhythmIssues(req: {
  readonly scenes: readonly RhythmScene[];
  readonly durationMs: number;
  readonly words: readonly RhythmWord[];
  readonly cadence: Cadence;
}): RhythmIssue[] {
  const scenes = [...req.scenes].sort((a, b) => a.fromMs - b.fromMs);
  const stretches = stretchesOf(scenes, req.durationMs);
  const out = [...planProblems(scenes, req.durationMs), ...anchorProblems(scenes, req.words)];
  const first = scenes[0];
  if (first !== undefined && first.fromMs < req.cadence.hookMs && !opensOnSplit(first, req.cadence))
    out.push(
      warning(
        'NOT_OPENING_ON_SPEAKER',
        `${first.label} starts at ${s(first.fromMs)}: the viewer meets the person first`,
      ),
    );
  if (stretches.at(-1)?.kind !== 'speaker' && scenes.length > 0)
    out.push(warning('NOT_CLOSING_ON_SPEAKER', 'the reel does not close on the speaker'));
  const atSceneCap = scenes.length >= req.cadence.maxScenes;
  stretches.forEach((st, i) => {
    const inner = i > 0 && i < stretches.length - 1;
    out.push(...stretchWarnings({ st, next: stretches[i + 1], inner, atSceneCap }, req.cadence));
  });
  return out;
}

/** Seconds of speaker alone, overlays (and splits) and covers: the share line of the table. */
export function rhythmShares(scenes: readonly RhythmScene[], durationMs: number) {
  const total = (kind: RhythmScene['kind']) =>
    scenes.filter((x) => x.kind === kind).reduce((n, x) => n + x.toMs - x.fromMs, 0);
  const overlay = total('overlay') + total('split');
  const cover = total('cover');
  const stage = total('stage');
  return {
    speakerMs: Math.max(0, durationMs - overlay - cover - stage),
    overlayMs: overlay,
    coverMs: cover,
    stageMs: stage,
  };
}
