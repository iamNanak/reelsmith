import type { FoundClips } from '../../application/find-clips.js';
import type { ClipRecord } from '../../domain/clip-record.js';
import { GRADE_PARTS } from '../../domain/virality.js';

/** Transcript text shown per clip; the clip_copy prompt carries the whole span. */
const TEXT_CHARS = 220;

export function clock(ms: number): string {
  const total = Math.round(ms / 100) / 10;
  const minutes = Math.floor(total / 60);
  const seconds = (total - minutes * 60).toFixed(1).padStart(4, '0');
  return `${String(minutes)}:${seconds}`;
}

export function spanText(clip: { startMs: number; endMs: number }): string {
  const length = ((clip.endMs - clip.startMs) / 1000).toFixed(1);
  return `${clock(clip.startMs)}–${clock(clip.endMs)} (${length} s)`;
}

function gradeLines(clip: ClipRecord): string[] {
  return GRADE_PARTS.map((part) => {
    const g = clip.grades[part];
    const label = part.charAt(0).toUpperCase() + part.slice(1);
    return `     ${label} ${g.grade}: ${g.reason}`;
  });
}

function notesLine(clip: ClipRecord): string[] {
  const scenes = Object.entries(clip.scenes ?? {});
  return [
    clip.title === undefined ? '' : `     title: ${clip.title}`,
    clip.hashtags === undefined ? '' : `     hashtags: ${clip.hashtags.join(' ')}`,
    ...scenes.map(([atMs, note]) => `     scene at ${clock(Number(atMs))}: ${note}`),
  ].filter((line) => line !== '');
}

export function clipLines(clip: ClipRecord, n: number): string[] {
  const text = clip.text.length > TEXT_CHARS ? `${clip.text.slice(0, TEXT_CHARS)}…` : clip.text;
  const shots = clip.shots.length === 0 ? '' : ` · shots ${clip.shots.join(', ')}`;
  return [
    `  ${String(n)}. ${clip.id}  ${spanText(clip)}  score ${String(clip.score)}/100  words ${String(clip.startWord)}–${String(clip.endWord)}${shots}`,
    ...(clip.scoreNote === undefined ? [] : [`     (${clip.scoreNote})`]),
    ...gradeLines(clip),
    ...notesLine(clip),
    `     "${text}"`,
  ];
}

function topicText(found: FoundClips, prompt: string | undefined): string {
  if (found.keywords.length > 0) {
    const unheard = found.topicUnheard ? ' (heard nowhere; ranked by score)' : '';
    return ` · topic words: ${found.keywords.join(', ')}${unheard}`;
  }
  return prompt === undefined ? '' : ' · prompt has no topic words; ranked by score';
}

export function foundHeader(
  found: FoundClips,
  req: { length: string; prompt?: string | undefined },
): string[] {
  const topic = topicText(found, req.prompt);
  return [
    ...repeatLines(found),
    `clips (${String(found.clips.length)} of ${String(found.considered)} sentence-bounded spans, length ${req.length}${topic}):`,
  ];
}

/** Repeated content (a talk given twice): how many spans were skipped, and a few examples. */
function repeatLines(found: FoundClips): string[] {
  const { duplicates } = found;
  if (duplicates.length === 0) return [];
  const pairs = new Map<string, string>();
  for (const d of duplicates) if (!pairs.has(d.sameAs)) pairs.set(d.sameAs, d.id);
  const examples = [...pairs]
    .slice(0, 3)
    .map(([kept, skipped]) => `${skipped} repeats ${kept}`)
    .join(', ');
  return [
    `repeats skipped: ${String(duplicates.length)} spans say nearly the same words as a clip below (${examples}).`,
  ];
}
