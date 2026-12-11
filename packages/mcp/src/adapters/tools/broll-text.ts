import type { Visual } from '@reelsmith/schema';
import type { BrollMomentResult, PickedBroll } from '../../application/broll.js';
import { shortTitle } from '../../domain/broll-plan.js';
import type { BrollCandidate } from '../../ports/broll-library.port.js';

function shape(c: BrollCandidate): string {
  if (c.video === true) return ', video clip (plays muted, from its liveliest part)';
  if (c.width === undefined || c.height === undefined) return '';
  const kind = c.height > c.width ? 'tall → full-screen' : 'wide → split';
  return `, ${String(c.width)}x${String(c.height)} ${kind}`;
}

function candidateLine(c: BrollCandidate, letter: string): string {
  const by = c.creator === undefined ? '' : ` by ${c.creator}`;
  const where = c.path ?? c.sourcePage;
  return `     ${letter}. ${c.id} "${shortTitle(c.title)}"${by}, ${c.licence}${shape(c)}${where === undefined ? '' : `; ${where}`}`;
}

export function momentLines(m: BrollMomentResult, i: number): string[] {
  const head = `  ${String(i + 1)}. words ${String(m.startWord)}–${String(m.endWord)} "${m.text}" search "${m.query}" (${m.reason})`;
  if (m.problem !== undefined) return [head, `     search failed: ${m.problem}`];
  if (m.candidates.length === 0)
    return [head, '     no CC0 or own picture found; try other words with searches'];
  return [head, ...m.candidates.map((c, j) => candidateLine(c, 'abcde'[j] ?? String(j)))];
}

/** A photo's move, or where a clip plays from, plus any note. */
function howShown(visual: Visual, note: string | undefined): string {
  const how =
    visual.template === 'video'
      ? `video from ${String(visual.data['startMs'])} ms`
      : String(visual.data['move']);
  return note === undefined ? how : `${how}; ${note}`;
}

export function pickedLines(p: PickedBroll): string[] {
  const asked = p.askedWords;
  const slid =
    asked === undefined
      ? ''
      : ` (moved from words ${String(asked.startWord)}–${String(asked.endWord)}, clear of a featured word or another picture)`;
  const at = `words ${String(p.pick.startWord)}–${String(p.pick.endWord)}${slid}`;
  if (p.file === undefined || p.visual === undefined) {
    return [
      `  ${p.pick.id} (${at}): ${p.problem?.code ?? 'FAILED'} ${p.problem?.message ?? ''}`.trimEnd(),
    ];
  }
  const c = p.file.candidate;
  const by = c.creator === undefined ? '' : ` by ${c.creator}`;
  const from = c.sourcePage === undefined ? '' : `, from ${c.sourcePage}`;
  return [
    `  ${p.pick.id} (${at}) → ${p.file.path}`,
    `     ${c.licence}${by}${from}; ${p.visual.layout}, ${howShown(p.visual, p.note)}`,
  ];
}
