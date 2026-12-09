import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

/** Script limits for the story tool (whitespace-separated words). */
export const MAX_SCRIPT_WORDS = 2000;
/** Stories are 30 fps, like most phone footage. */
export const STORY_FRAME_RATE = { num: 30, den: 1 } as const;
const MAX_NAME_LENGTH = 60;

/**
 * Backdrop palettes, dark first so white captions stay readable. Styles carry no colours
 * yet, so a style id picks one by a stable hash: the same style always gets the same look.
 */
export const STORY_PALETTES: Readonly<Record<string, readonly string[]>> = {
  midnight: ['#0b1026', '#3a1c71', '#0e7c86'],
  ember: ['#1a0b0b', '#7a1f1f', '#c8692b'],
  forest: ['#08140e', '#1f4d3a', '#5e8f4f'],
  ocean: ['#050a1a', '#123c69', '#2b8fb3'],
  plum: ['#160a1f', '#5b2a86', '#b04a82'],
  slate: ['#0d0f14', '#2b3340', '#5f6f82'],
};
const PALETTE_NAMES = Object.keys(STORY_PALETTES);

function stableHash(text: string): number {
  let hash = 0;
  for (const char of text) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash;
}

/** The palette for a style: "midnight" without one, else one chosen by the style id. */
export function storyPalette(styleId: string | undefined): {
  readonly name: string;
  readonly colors: readonly string[];
} {
  const name =
    styleId === undefined
      ? 'midnight'
      : (PALETTE_NAMES[stableHash(styleId) % PALETTE_NAMES.length] ?? 'midnight');
  return { name, colors: STORY_PALETTES[name] ?? [] };
}

export function scriptWordCount(script: string): number {
  return script.split(/\s+/u).filter((word) => word !== '').length;
}

/** SCRIPT_EMPTY or SCRIPT_TOO_LONG when the script is outside 1–2000 words. */
export function checkScriptLength(script: string): Result<number, EngineError> {
  const count = scriptWordCount(script);
  if (count === 0) {
    return err(engineError('SCRIPT_EMPTY', 'The script is empty.', 'Pass the story text.'));
  }
  if (count > MAX_SCRIPT_WORDS) {
    return err(
      engineError(
        'SCRIPT_TOO_LONG',
        `The script has ${String(count)} words; the limit is ${String(MAX_SCRIPT_WORDS)}.`,
        'Shorten it or split it into several stories.',
      ),
    );
  }
  return ok(count);
}

/**
 * The backdrop's file name, which is also the reel's name ("Why sleep matters" →
 * "Why sleep matters.mp4"). Letters in any script, digits, spaces and dashes are kept.
 */
export function storyFileName(title: string | undefined, script: string): string {
  const named = title?.trim() ?? '';
  const cleaned = (named === '' ? firstWords(script) : named)
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N} _-]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim();
  return `${cleaned === '' ? 'story' : cleaned}.mp4`;
}

function firstWords(script: string): string {
  return script.split(/\s+/u).filter(Boolean).slice(0, 6).join(' ');
}

/** "story-" + 16 hex characters of the story's content hash: a safe folder name and id. */
export function storyIdFromHash(hash: string): string {
  return `story-${hash.slice(0, 16)}`;
}

/**
 * A plan to start from: the backdrop as the source, captions on, nothing cut, the style
 * with empty slots except the hook card when one is given (see story-hook.ts). The agent
 * fills the slots (and visuals) and sends it to plan_edit.
 */
export function starterStoryPlan(req: {
  readonly backdropPath: string;
  readonly analysisId: string;
  readonly styleId: string;
  readonly hook?: { readonly text: string } | undefined;
}): Record<string, unknown> {
  return {
    version: 1,
    source: { kind: 'clip', path: req.backdropPath, analysisId: req.analysisId },
    canvases: ['9:16'],
    cuts: [],
    captions: { enabled: true, emphasis: [], overrides: [] },
    style: { id: req.styleId, slots: req.hook === undefined ? {} : { hook: req.hook } },
    audio: {},
  };
}
