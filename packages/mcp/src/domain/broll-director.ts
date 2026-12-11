import type { TranscriptWord } from '@reelsmith/schema';
import { picturePhrases } from './broll-moments.js';
import { rhythmIssues, rhythmShares, type RhythmIssue, type RhythmScene } from './broll-rhythm.js';
import type { Cadence } from './director-cadence.js';
import { spokenDigits, type GraphicMoment } from './director-graphics.js';
import { lineIdeas, pictureQuery, type LinePicture } from './director-ideas.js';
import { openerIdea } from './director-layouts.js';
import { directorLines, type DirectorLine } from './director-lines.js';
import { ideaWindow, scheduleBeats, type ScheduleInput } from './director-schedule.js';
import type { BeatIdea, BrollRoute, DirectorBeat } from './director-types.js';

export interface DirectorInput {
  /** Words left after the plan's cuts, with output times and their transcript `i`. */
  readonly words: readonly TranscriptWord[];
  readonly durationMs: number;
  /** viz's data-visual moments over the transcript. */
  readonly moments: readonly GraphicMoment[];
  /** The plan's captions.emphasis word indexes. */
  readonly emphasis: ReadonlySet<number>;
  readonly replace: readonly { readonly from: string; readonly to: string }[];
  readonly cadence: Cadence;
  readonly routes: ReadonlySet<BrollRoute>;
  /** Word ranges the plan already shows something on: no B-roll there. */
  readonly avoid?: readonly { readonly startWord: number; readonly endWord: number }[];
  /** The plan's featured cues: a split or cover over one hides it (CUE_IN_SPLIT). */
  readonly cues?: readonly { readonly startWord: number; readonly endWord: number }[];
}

export interface DirectorResult {
  readonly beats: readonly DirectorBeat[];
  readonly issues: readonly RhythmIssue[];
  readonly shares: ReturnType<typeof rhythmShares>;
}

function fixer(rules: DirectorInput['replace']) {
  return (text: string) =>
    rules.reduce((out, rule) => {
      const escaped = rule.from.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      return out.replace(new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'gu'), rule.to);
    }, text);
}

function picturesIn(input: DirectorInput, line: DirectorLine): LinePicture[] {
  const words = input.words;
  return picturePhrases(words, { replace: input.replace })
    .map((p) => ({ ...p, startWord: words[p.start]?.i ?? -1, endWord: words[p.end]?.i ?? -1 }))
    .filter((p) => p.startWord >= line.startWord && p.endWord <= line.endWord);
}

/** `opens`: the reel's first line, inside the hook: only the opening split may show there. */
function ideasFor(input: DirectorInput, line: DirectorLine, opens: boolean): BeatIdea[] {
  const words = input.words.filter((w) => w.i >= line.startWord && w.i <= line.endWord);
  const found = input.moments.filter(
    (m) => m.startWord >= line.startWord && m.endWord <= line.endWord,
  );
  const digits = spokenDigits(words).filter(
    (d) => !found.some((m) => d.startWord >= m.startWord && d.startWord <= m.endWord),
  );
  const moments = [...found, ...digits];
  const fix = fixer(input.replace);
  const ideaInput = {
    words,
    emphasis: input.emphasis,
    fix,
    moments,
    pictures: picturesIn(input, line),
  };
  const free = (idea: BeatIdea) =>
    !(input.avoid ?? []).some((a) => idea.startWord <= a.endWord && a.startWord <= idea.endWord);
  const opener = opens ? openerIdea(ideaInput, pictureQuery(ideaInput)) : undefined;
  const split = opener !== undefined && input.routes.has(opener.route) ? [opener] : [];
  // Last, so the line's other ideas keep their alternative numbers.
  return [...lineIdeas(ideaInput, input.routes), ...split].filter(free);
}

/** The beats under B-roll as rhythm scenes, in output ms. */
function beatScenes(schedule: ScheduleInput, beats: readonly DirectorBeat[]): RhythmScene[] {
  const scenes = beats.flatMap((beat): RhythmScene[] => {
    const idea = beat.idea;
    if (beat.treatment === 'stage' && idea === undefined)
      return [{ kind: 'stage', fromMs: beat.startMs, toMs: beat.endMs, label: `${beat.id} stage` }];
    if (idea === undefined || beat.treatment === 'speaker') return [];
    const speech = { from: schedule.wordAt(idea.startWord), to: schedule.wordAt(idea.endWord) };
    // A stage spans its whole beat; the card on it keeps its own timing inside.
    const window =
      beat.treatment === 'stage'
        ? { fromMs: beat.startMs, toMs: beat.endMs }
        : ideaWindow(schedule, idea);
    return [
      {
        kind: beat.treatment,
        ...window,
        ...(speech.from === undefined ? {} : { speechFromMs: speech.from.startMs }),
        ...(speech.to === undefined ? {} : { speechToMs: speech.to.endMs }),
        label: `${beat.id} ${idea.template}`,
        ...(idea.broll?.layout === 'split-top' ? { opener: true } : {}),
      },
    ];
  });
  // A visual is gone by the time the next one enters (viz exitByMs).
  return scenes.map((scene, k) => {
    const next = scenes[k + 1];
    return next === undefined ? scene : { ...scene, toMs: Math.min(scene.toMs, next.fromMs) };
  });
}

/**
 * The B-roll director: the transcript in lines, every way each line could be shown (receipts,
 * the speaker's own lists and numbers, named things, concrete things, key words), one choice
 * per line under the cadence, and the rhythm checks on the result. Pure.
 */
export function directBroll(input: DirectorInput): DirectorResult {
  const lines = directorLines(input.words, { maxMs: input.cadence.beatMaxMs });
  const byIndex = new Map(input.words.map((w) => [w.i, w.range] as const));
  const schedule: ScheduleInput = {
    lines,
    ideas: new Map(
      lines.map((line, k) => [
        line.id,
        ideasFor(input, line, k === 0 && line.startMs < input.cadence.hookMs),
      ]),
    ),
    wordAt: (i) => {
      const range = byIndex.get(i);
      return range === undefined ? undefined : { startMs: range.startMs, endMs: range.endMs };
    },
    durationMs: input.durationMs,
    cadence: input.cadence,
    cues: input.cues ?? [],
    avoid: input.avoid ?? [],
  };
  const beats = scheduleBeats(schedule);
  const scenes = beatScenes(schedule, beats);
  const words = input.words.map((w) => ({
    text: w.text,
    startMs: w.range.startMs,
    endMs: w.range.endMs,
  }));
  return {
    beats,
    issues: rhythmIssues({ scenes, durationMs: input.durationMs, words, cadence: input.cadence }),
    shares: rhythmShares(scenes, input.durationMs),
  };
}
