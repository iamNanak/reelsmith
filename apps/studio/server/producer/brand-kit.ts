// The brand kit: what a person's reels always share. Only the parts the plan has fields for are
// applied as edits (music, caption preset, vocabulary as caption replace rules); colours, logo
// and fonts are kept for the schema to grow into, and intro/outro clips join new edits.
import type { EditPlan } from '@reelsmith/schema';
import type { Command } from './edit-agent.port.js';

export interface VocabularyEntry {
  readonly from: string;
  readonly to: string;
}

export interface BrandKit {
  readonly name: string;
  readonly colours: readonly string[];
  readonly logoPath?: string;
  readonly introPath?: string;
  readonly outroPath?: string;
  readonly musicTrackId?: string;
  readonly musicGainDb?: number;
  readonly captionPreset?: string;
  readonly fontIds: readonly string[];
  readonly vocabulary: readonly VocabularyEntry[];
  /** Apply the kit to the first plan of every newly opened clip. */
  readonly applyToNew: boolean;
}

export const EMPTY_KIT: BrandKit = {
  name: 'My brand',
  colours: [],
  fontIds: [],
  vocabulary: [],
  applyToNew: false,
};

const COLOUR = /^#[0-9a-f]{6}$/i;

function text(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : undefined;
}

function strings(value: unknown, keep: (s: string) => boolean, max: number): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && keep(v)).slice(0, max)
    : [];
}

function vocabulary(value: unknown): VocabularyEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry: unknown) => {
      const e = (entry ?? {}) as { from?: unknown; to?: unknown };
      const from = text(e.from, 60);
      const to = text(e.to, 40);
      return from === undefined || to === undefined ? [] : [{ from, to }];
    })
    .slice(0, 50);
}

function optional(key: string, value: string | number | undefined): Record<string, unknown> {
  return value === undefined ? {} : { [key]: value };
}

/** A kit from untrusted JSON: unknown fields dropped, every field bounded. */
export function parseBrandKit(raw: Record<string, unknown>): BrandKit {
  const gain =
    typeof raw['musicGainDb'] === 'number'
      ? Math.min(0, Math.max(-30, raw['musicGainDb']))
      : undefined;
  return {
    name: text(raw['name'], 80) ?? EMPTY_KIT.name,
    colours: strings(raw['colours'], (c) => COLOUR.test(c), 8),
    fontIds: strings(raw['fontIds'], (f) => /^[a-z0-9:._-]{1,80}$/i.test(f), 6),
    vocabulary: vocabulary(raw['vocabulary']),
    applyToNew: raw['applyToNew'] === true,
    ...optional('logoPath', text(raw['logoPath'], 1024)),
    ...optional('introPath', text(raw['introPath'], 1024)),
    ...optional('outroPath', text(raw['outroPath'], 1024)),
    ...optional('musicTrackId', text(raw['musicTrackId'], 120)),
    ...optional('musicGainDb', gain),
    ...optional('captionPreset', text(raw['captionPreset'], 64)),
  };
}

function said(spoken: string, from: string): boolean {
  const words = from
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ''));
  const heard = ` ${spoken.toLowerCase().replace(/[^\p{L}\p{N}'\s-]/gu, '')} `;
  return heard.includes(` ${words.join(' ')} `);
}

/**
 * The revise commands that put the kit on a plan; empty when the plan already matches.
 * Vocabulary only for words actually spoken in this clip (`spoken`: the transcript text).
 */
function musicCommand(kit: BrandKit, plan: EditPlan): Command[] {
  if (kit.musicTrackId === undefined) return [];
  const now = plan.audio.music;
  const music = {
    id: 'music-1',
    gainDb: -6,
    duckDb: 12,
    fit: 'loop',
    fadeOutMs: 1500,
    ...now,
    trackId: kit.musicTrackId,
    ...(kit.musicGainDb === undefined ? {} : { gainDb: kit.musicGainDb }),
  };
  const same = now?.trackId === music.trackId && now.gainDb === music.gainDb;
  return same ? [] : [{ op: 'set_music', music }];
}

export function brandCommands(kit: BrandKit, req: { plan: EditPlan; spoken: string }): Command[] {
  const { plan } = req;
  const commands = musicCommand(kit, plan);
  if (kit.captionPreset !== undefined && plan.captions.preset !== kit.captionPreset) {
    commands.push({ op: 'set_caption_preset', preset: kit.captionPreset });
  }
  for (const entry of kit.vocabulary.filter((v) => said(req.spoken, v.from))) {
    const now = plan.captions.replace.find(
      (r) => r.from.toLowerCase() === entry.from.toLowerCase(),
    );
    if (now?.to !== entry.to) commands.push({ op: 'set_caption_replace', ...entry });
  }
  return commands.slice(0, 30);
}
