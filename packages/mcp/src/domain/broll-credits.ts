import type { BrollWindow, Candidate, ResearchRecord } from './broll-research.js';

const moment = (w: BrollWindow) => `${w.inSec.toFixed(1)}–${w.outSec.toFixed(1)} s`;

function usedBy(record: ResearchRecord, windowIds?: readonly string[]) {
  const wanted = windowIds === undefined ? undefined : new Set(windowIds);
  const windows = record.windows.filter(
    (w) => w.verdict === 'pass' && (wanted === undefined || wanted.has(w.id)),
  );
  const candidates = record.candidates.filter((c) => windows.some((w) => w.candidate === c.id));
  return { windows, candidates };
}

function creditLine(c: Candidate, windows: readonly BrollWindow[]): string {
  const mine = windows.filter((w) => w.candidate === c.id);
  const moments = mine.map((w) => `${moment(w)} (${w.beat})`).join(', ');
  return `${c.title}: ${c.creator} · ${c.source} · used ${moments}`;
}

/** Creators to ask: everyone but the user's own footage. */
function toAsk(candidates: readonly Candidate[]): string[] {
  const names = candidates.filter((c) => c.platform !== 'file').map((c) => c.creator);
  return [...new Set(names)];
}

/**
 * The credits file that sits next to a render: every creator's handle, the URL and the
 * moments used, and a reminder that a credit line is not permission.
 */
export function creditsText(record: ResearchRecord, windowIds?: readonly string[]): string {
  const { windows, candidates } = usedBy(record, windowIds);
  const ask = toAsk(candidates);
  const lines = [
    `Footage credits for "${record.topic}" (paste at the end of the post caption):`,
    '',
    ...candidates.map((c) => creditLine(c, windows)),
    '',
    ask.length === 0
      ? 'All footage is your own.'
      : `Permission still needed: before posting, ask ${ask.join(', ')} for permission to use their footage. The credit line alone does not give us the rights.`,
    '',
    'Sources:',
    ...candidates.map((c) => c.source),
    '',
  ];
  return lines.join('\n');
}
