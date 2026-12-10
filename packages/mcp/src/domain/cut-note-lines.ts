import type { CutNotes } from '@reelsmith/analyze';
import type { TimeRange } from '@reelsmith/schema';

/** Pace cuts listed in full up to this many; the rest are counted. */
const MAX_TIGHTEN_LINES = 24;
const QUOTE_CHARS = 70;

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function span(range: TimeRange): string {
  return `${seconds(range.startMs)}–${seconds(range.endMs)}`;
}

function quote(text: string): string {
  return `"${text.length > QUOTE_CHARS ? `${text.slice(0, QUOTE_CHARS - 1)}…` : text}"`;
}

/** The analyze summary's lines on why the suggested cuts are what they are. */
export function cutNoteLines(notes: CutNotes | undefined): string[] {
  if (notes === undefined) return [];
  return [
    ...takeLines(notes),
    ...restartLines(notes),
    ...tightenLines(notes),
    ...voiceLines(notes),
  ];
}

function takeLines(notes: CutNotes): string[] {
  if (notes.takes.length === 0) return [];
  return [
    `best takes (${String(notes.takes.length)} sentence${notes.takes.length === 1 ? '' : 's'} said more than once; the other takes are retake cuts above):`,
    ...notes.takes.flatMap((group, k) => [
      `  ${String(k + 1)}. ${group.reason}`,
      ...group.attempts.map(
        (attempt) =>
          `     ${attempt.kept ? 'keep' : 'drop'} ${span(attempt.range)} ${quote(attempt.text)}${attempt.flaws.length === 0 ? '' : ` (${attempt.flaws.join(', ')})`}`,
      ),
    ]),
  ];
}

function restartLines(notes: CutNotes): string[] {
  const lines = notes.restarts.map(
    (note) =>
      `  ${seconds(note.atMs)} ${note.text}${note.cut === undefined ? '' : ` [cut ${span(note.cut)}]`}`,
  );
  if (notes.restartCheckSkipped !== undefined) {
    return [`hidden-restart check skipped: ${notes.restartCheckSkipped}`, ...lines];
  }
  if (notes.restartPartsHeard === undefined) return lines;
  const heard = `hidden-restart check (${String(notes.restartPartsHeard)} parts transcribed on their own)`;
  return [lines.length === 0 ? `${heard}: no restarts found` : `${heard}:`, ...lines];
}

function tightenLines(notes: CutNotes): string[] {
  if (notes.tighten.length === 0) return [];
  const shown = notes.tighten
    .slice(0, MAX_TIGHTEN_LINES)
    .map(
      (cut) =>
        `  ${cut.id} ${span(cut.range)} (startMs ${String(cut.range.startMs)}, endMs ${String(cut.range.endMs)})`,
    );
  const more = notes.tighten.length - shown.length;
  return [
    `optional pace cuts (${String(notes.tighten.length)}; pauses over 0.26 s cut to 0.18 s; add them to plan.cuts with reason dead-air for a tighter pace; plan_edit may warn CUT_TOO_TIGHT on them because the voice, not whisper's word times, set their edges):`,
    ...shown,
    ...(more > 0 ? [`  (${String(more)} more not shown)`] : []),
  ];
}

function voiceLines(notes: CutNotes): string[] {
  return notes.voiceThresholdDb === undefined
    ? []
    : [
        `cut edges set from the voice (${notes.voiceThresholdDb.toFixed(0)} dBFS): ${String(notes.edgesMoved)} edge${notes.edgesMoved === 1 ? '' : 's'} moved`,
      ];
}
