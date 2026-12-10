// Turns a plan plus its analysis into timeline items, one row per track, in SOURCE time.
import type { Analysis, EditPlan, PlanIssue, TimeRange } from '@reelsmith/schema';
import { hookOf, featuredOf, type Anchor } from '../plan-slots.js';

export const TRACKS = [
  { id: 'words', label: 'Words', color: '#3F3F46' },
  { id: 'cuts', label: 'Cuts', color: '#F43F5E' },
  { id: 'captions', label: 'Emphasis', color: '#FFD23F' },
  { id: 'featured', label: 'Featured', color: '#B6FF3B' },
  { id: 'hook', label: 'Hook', color: '#F472B6' },
  { id: 'camera', label: 'Camera', color: '#22D3EE' },
  { id: 'grade', label: 'Grade', color: '#A78BFA' },
  { id: 'visuals', label: 'Visuals', color: '#60A5FA' },
  { id: 'music', label: 'Music', color: '#34D399' },
  { id: 'sfx', label: 'SFX', color: '#FB923C' },
] as const;

export type TrackId = (typeof TRACKS)[number]['id'];

/** How an item can be dragged: range edges in ms, word anchors (snapped), a point, or not. */
export type Editable = 'range' | 'anchor' | 'point' | 'none';

export interface TrackItem {
  readonly key: string;
  readonly track: TrackId;
  readonly range: TimeRange;
  readonly label: string;
  readonly editable: Editable;
  /** The plan path this item comes from, e.g. `cuts[2]`; issues match on it. */
  readonly path: string;
  readonly issues: readonly PlanIssue[];
}

type Words = Analysis['transcript']['words'];
type Draft = Omit<TrackItem, 'issues'>;

export function anchorRange(anchor: Anchor, words: Words): TimeRange | undefined {
  const first = words[anchor.startWord];
  const last = words[anchor.endWord];
  if (first === undefined || last === undefined) return undefined;
  return { startMs: first.range.startMs, endMs: last.range.endMs };
}

/** An issue belongs to an item when its path is the item's path or inside it. */
export function issueMatches(issuePath: string, itemPath: string): boolean {
  if (issuePath === itemPath) return true;
  return issuePath.startsWith(`${itemPath}.`) || issuePath.startsWith(`${itemPath}[`);
}

export function buildTrackItems(req: {
  plan: EditPlan;
  analysis: Analysis;
  issues: readonly PlanIssue[];
}): TrackItem[] {
  const { plan, analysis } = req;
  const words = analysis.transcript.words;
  const drafts: Draft[] = [
    ...wordItems(plan, words),
    ...plan.cuts.map((cut, i): Draft => ({
      key: `cut:${cut.id}`,
      track: 'cuts',
      range: cut.range,
      label: cut.reason,
      editable: 'range',
      path: `cuts[${String(i)}]`,
    })),
    ...featuredItems(plan, words),
    ...hookItems(plan, words),
    ...cameraItems(plan),
    ...gradeItems(plan, analysis),
    ...visualItems(plan, words),
    ...audioItems(plan, analysis),
  ];
  return drafts.map((draft) => ({
    ...draft,
    issues: req.issues.filter((issue) => issueMatches(issue.path, draft.path)),
  }));
}

function wordItems(plan: EditPlan, words: Words): Draft[] {
  const emphasis = new Set(plan.captions.emphasis);
  return words.flatMap((word, i): Draft[] => {
    const item: Draft = {
      key: `word:${String(i)}`,
      track: 'words',
      range: word.range,
      label: word.text,
      editable: 'none',
      path: `words[${String(i)}]`,
    };
    if (!emphasis.has(i)) return [item];
    const at = plan.captions.emphasis.indexOf(i);
    const mark: Draft = {
      ...item,
      key: `emph:${String(i)}`,
      track: 'captions',
      path: `captions.emphasis[${String(at)}]`,
    };
    return [item, mark];
  });
}

function featuredItems(plan: EditPlan, words: Words): Draft[] {
  return featuredOf(plan).flatMap((entry, i): Draft[] => {
    const range = anchorRange(entry.anchor, words);
    if (range === undefined) return [];
    const label =
      entry.text ??
      words
        .slice(entry.anchor.startWord, entry.anchor.endWord + 1)
        .map((w) => w.text)
        .join(' ');
    return [
      {
        key: `feat:${entry.id}`,
        track: 'featured',
        range,
        label,
        editable: 'anchor',
        path: `style.slots.featured[${String(i)}]`,
      },
    ];
  });
}

function hookItems(plan: EditPlan, words: Words): Draft[] {
  const hook = hookOf(plan);
  if (hook === undefined) return [];
  const until = hook.untilWord === undefined ? undefined : words[hook.untilWord];
  const startMs = words[0]?.range.startMs ?? 0;
  const endMs = until?.range.endMs ?? startMs + 3000;
  return [
    {
      key: 'hook',
      track: 'hook',
      range: { startMs, endMs },
      label: hook.text,
      editable: 'anchor',
      path: 'style.slots.hook',
    },
  ];
}

function cameraItems(plan: EditPlan): Draft[] {
  return (plan.camera?.moves ?? []).map((move, i) => ({
    key: `cam:${move.id}`,
    track: 'camera',
    range: move.range,
    label: `${move.kind} ×${move.scale.toFixed(2)}`,
    editable: 'range',
    path: `camera.moves[${String(i)}]`,
  }));
}

function gradeItems(plan: EditPlan, analysis: Analysis): Draft[] {
  const grade = plan.grade;
  if (grade === undefined) return [];
  const whole = { startMs: 0, endMs: analysis.media.durationMs };
  const base: Draft = {
    key: 'grade',
    track: 'grade',
    range: whole,
    label: `${grade.lutId} ${String(Math.round(grade.strength * 100))}%`,
    editable: 'none',
    path: 'grade',
  };
  const ranges = (grade.ranges ?? []).flatMap((r, i): Draft[] => {
    const range = anchorRange(r.anchor, analysis.transcript.words);
    return range === undefined
      ? []
      : [
          {
            key: `grade:${String(i)}`,
            track: 'grade',
            range,
            label: r.lutId,
            editable: 'anchor',
            path: `grade.ranges[${String(i)}]`,
          },
        ];
  });
  return grade.strength > 0 || ranges.length === 0 ? [base, ...ranges] : ranges;
}

function visualItems(plan: EditPlan, words: Words): Draft[] {
  return (plan.visuals ?? []).flatMap((visual, i): Draft[] => {
    const range = anchorRange(visual.anchor, words);
    return range === undefined
      ? []
      : [
          {
            key: `vis:${visual.id}`,
            track: 'visuals',
            range,
            label: `${visual.template} · ${visual.layout}`,
            editable: 'anchor',
            path: `visuals[${String(i)}]`,
          },
        ];
  });
}

/** A sound effect is a point; it gets a short box so it can be grabbed. */
export const SFX_BOX_MS = 320;

function audioItems(plan: EditPlan, analysis: Analysis): Draft[] {
  const music = plan.audio.music;
  const items: Draft[] = [];
  if (music !== undefined) {
    const range = { startMs: 0, endMs: analysis.media.durationMs };
    items.push({
      key: 'music',
      track: 'music',
      range,
      label: `${music.trackId} ${String(music.gainDb)} dB`,
      editable: 'none',
      path: 'audio.music',
    });
  }
  (plan.audio.sfx ?? []).forEach((sfx, i) => {
    const range = { startMs: sfx.atMs, endMs: sfx.atMs + SFX_BOX_MS };
    items.push({
      key: `sfx:${sfx.id}`,
      track: 'sfx',
      range,
      label: sfx.trackId,
      editable: 'point',
      path: `audio.sfx[${String(i)}]`,
    });
  });
  return items;
}
