// Pure helpers of the producer panels (no DOM), so they are tested on their own.
import type { StyleProfile } from '@reelsmith/schema';

/** Moves the item at `from` one place up (-1) or down (+1); out of range leaves the list as is. */
export function moveItem<T>(list: readonly T[], from: number, by: -1 | 1): T[] {
  const to = from + by;
  const out = [...list];
  const item = out[from];
  if (item === undefined || to < 0 || to >= out.length) return out;
  out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** What a profile says, in the words a person would use. */
export function describeProfile(p: StyleProfile): { label: string; value: string }[] {
  const perLine = p.captions.wordsPerLine;
  let lines = '';
  if (perLine === 1) lines = ', one word at a time';
  else if (perLine !== undefined) lines = `, about ${String(perLine)} words a line`;
  let where = 'lower third';
  if (p.captions.yFraction < 0.4) where = 'top';
  else if (p.captions.yFraction < 0.65) where = 'middle';
  const bpm =
    p.music.bpm === undefined
      ? ''
      : `, about ${String(Math.round(p.music.bpm))} bpm (${p.music.bpm >= 110 ? 'upbeat' : 'calm'})`;
  return [
    {
      label: 'Pacing',
      value: `${p.cuts.perMinute.toFixed(1)} cuts a minute, a shot every ${(p.cuts.medianShotMs / 1000).toFixed(1)} s`,
    },
    {
      label: 'Captions',
      value: `${p.captions.case === 'upper' ? 'UPPERCASE' : 'as spoken'}, ${where}${lines}`,
    },
    { label: 'Music', value: p.music.present ? `music under speech${bpm}` : 'no music' },
  ];
}

/** "heard = written" lines → vocabulary entries; lines without both sides are skipped. */
export function parseVocabulary(text: string): { from: string; to: string }[] {
  return text.split('\n').flatMap((line) => {
    const [from, ...rest] = line.split('=');
    const to = rest.join('=').trim();
    return from === undefined || from.trim() === '' || to === '' ? [] : [{ from: from.trim(), to }];
  });
}

export function vocabularyText(entries: readonly { from: string; to: string }[]): string {
  return entries.map((e) => `${e.from} = ${e.to}`).join('\n');
}
