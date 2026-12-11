// What the research forms hold, and the tool arguments (or a plain reason why not) built from them.

export interface CandidateDraft {
  url: string;
  /** `folder:<file>` of a file in the B-roll folder; wins over the url when set. */
  file: string;
  creator: string;
  title: string;
  proves: string;
  showsClaim: boolean;
  publishedAt: string;
  characters: string;
}

export function emptyDraft(): CandidateDraft {
  return {
    url: '',
    file: '',
    creator: '',
    title: '',
    proves: '',
    showsClaim: false,
    publishedAt: '',
    characters: '',
  };
}

export type Built<T> = { ok: true; value: T } | { ok: false; reason: string };

export function platformOf(url: string): 'x' | 'youtube' | 'reddit' | 'web' {
  const host = /^https?:\/\/(?:www\.|m\.)?([^/?#]+)/iu.exec(url.trim())?.[1]?.toLowerCase() ?? '';
  if (host === 'x.com' || host === 'twitter.com') return 'x';
  if (host === 'youtube.com' || host === 'youtu.be') return 'youtube';
  if (host.endsWith('reddit.com')) return 'reddit';
  return 'web';
}

function sourceOf(d: CandidateDraft): Built<{ platform: string; source: string }> {
  if (d.file !== '') return { ok: true, value: { platform: 'file', source: d.file } };
  const url = d.url.trim();
  if (!/^https?:\/\/\S+\.\S+/iu.test(url))
    return { ok: false, reason: 'Paste the clip’s link, or pick a file from your B-roll folder.' };
  return { ok: true, value: { platform: platformOf(url), source: url } };
}

function missing(d: CandidateDraft): string | undefined {
  if (d.creator.trim() === '') return 'Add who posted it (a handle or channel).';
  if (d.title.trim() === '') return 'Add the clip’s title.';
  if (d.proves.trim().length < 3) return 'Say in a few words why it proves this beat.';
  if (d.publishedAt !== '' && !/^\d{4}-\d{2}-\d{2}$/u.test(d.publishedAt))
    return 'The date must look like 2026-12-01.';
  return undefined;
}

/** One log_broll_candidate entry; a missing date stays out (the tool flags it as unknown). */
export function candidateArgs(beat: string, d: CandidateDraft): Built<Record<string, unknown>> {
  const src = sourceOf(d);
  if (!src.ok) return src;
  const problem = missing(d);
  if (problem !== undefined) return { ok: false, reason: problem };
  const characters = d.characters
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c !== '')
    .slice(0, 6);
  return {
    ok: true,
    value: {
      beat,
      ...src.value,
      creator: d.creator.trim(),
      title: d.title.trim(),
      proves: d.proves.trim(),
      showsClaim: d.showsClaim,
      ...(d.publishedAt === '' ? {} : { publishedAt: d.publishedAt }),
      ...(characters.length === 0 ? {} : { characters }),
    },
  };
}

export interface Eyes {
  logos: boolean;
  hud: boolean;
  cursor: boolean;
  subtitles: boolean;
  subjectCentred: boolean;
  showsClaim: boolean;
}

/** The questions the user answers from the stills, in the tool's own terms. */
export const EYES_QUESTIONS: readonly { key: keyof Eyes; label: string }[] = [
  { key: 'logos', label: 'A logo, channel bug or watermark is visible' },
  { key: 'hud', label: 'Game HUD, player controls or an overlay is visible' },
  { key: 'cursor', label: 'A mouse cursor is visible' },
  { key: 'subtitles', label: 'Burned-in subtitles or captions are visible' },
  { key: 'subjectCentred', label: 'The subject sits in the middle' },
  { key: 'showsClaim', label: 'It shows the claimed thing, not just the scene' },
];

export function cleanEyes(): Eyes {
  return {
    logos: false,
    hud: false,
    cursor: false,
    subtitles: false,
    subjectCentred: false,
    showsClaim: false,
  };
}

export interface MomentDraft {
  inSec: string;
  outSec: string;
}

/** One check_broll_window window; eyes only once the user said they looked at the stills. */
export function windowArgs(
  at: { candidate: string; beat: string },
  m: MomentDraft,
  eyes?: Eyes,
): Built<Record<string, unknown>> {
  const inSec = Number(m.inSec);
  const outSec = Number(m.outSec);
  if (m.inSec.trim() === '' || m.outSec.trim() === '' || !Number.isFinite(inSec + outSec))
    return { ok: false, reason: 'Set where the moment starts and ends, in seconds.' };
  if (inSec < 0 || outSec <= inSec)
    return { ok: false, reason: 'The end must come after the start.' };
  const window = { candidate: at.candidate, beat: at.beat, inSec, outSec };
  return { ok: true, value: eyes === undefined ? window : { ...window, eyes } };
}

export function percentDone(total: number, done: number): number {
  return total === 0 ? 100 : Math.min(100, Math.round((done / total) * 100));
}
