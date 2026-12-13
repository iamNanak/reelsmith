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

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/**
 * Where the comment box goes: above its anchor, centred on it, inside the viewport; moved beside
 * `avoid` (the video) when it would cover it and there is room on either side.
 */
export function placeCommentBox(req: {
  anchor: Box;
  size: { width: number; height: number };
  viewport: { width: number; height: number };
  avoid?: Box | undefined;
}): { left: number; top: number } {
  const { anchor, size, viewport, avoid } = req;
  const maxLeft = viewport.width - size.width - 8;
  const centred = Math.min(maxLeft, Math.max(8, anchor.left + anchor.width / 2 - size.width / 2));
  const top = Math.max(8, anchor.top - size.height - 10);
  if (avoid === undefined || !overlaps({ left: centred, top, ...size }, avoid)) {
    return { left: centred, top };
  }
  const right = avoid.left + avoid.width + 12;
  if (right <= maxLeft) return { left: right, top };
  const left = avoid.left - 12 - size.width;
  return { left: left >= 8 ? left : centred, top };
}

const PLAIN: Readonly<Record<string, string>> = {
  UNKNOWN_KEY: 'this style does not take that kind of change',
  CAPTION_TWEAK_INVALID: 'that is outside what the caption style allows',
  NO_CHANGE: 'the reel is already like that',
  INVALID_COMMAND: 'the editor cannot make that change',
};

/** One plain sentence for a refused comment, from the errors only (plan warnings are not news). */
export function refusalSentence(
  issues: readonly { severity: string; code: string; message: string }[],
): {
  sentence: string;
  details: string[];
} {
  const errors = issues.filter((i) => i.severity === 'error');
  const first = errors[0];
  if (first === undefined) return { sentence: 'That change was not applied.', details: [] };
  const why = PLAIN[first.code] ?? first.message.replace(/\.$/, '');
  return {
    sentence: `Not applied: ${why}.`,
    details: errors.map((i) => i.message),
  };
}

/** The name a version is saved under: what was typed, or "Version N" after the saved ones. */
export function versionName(typed: string, saved: number): string {
  const name = typed.trim();
  return name === '' ? `Version ${String(saved + 1)}` : name;
}
