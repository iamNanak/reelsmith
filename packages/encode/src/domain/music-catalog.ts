import { closestKey, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { z } from 'zod';

/**
 * The music catalogue (`assets/music/index.json`): CC0 tracks a plan's `audio.music.trackId`
 * can name. The audio is never committed: each entry says where the original lives, its
 * sha256, and how to cut it; the asset store downloads it on the user's machine (install_assets,
 * or `music:fetch` for developers) and the music finisher processes it.
 */

const MUSIC_MOODS = [
  'upbeat',
  'pop',
  'happy',
  'chill',
  'lofi',
  'cinematic',
  'epic',
  'dramatic',
  'corporate',
  'inspiring',
  'hiphop',
  'acoustic',
  'warm',
  'tension',
  'dark',
  'playful',
  'funk',
  'jazz',
  'electronic',
  'summer',
] as const;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'a lowercase hex sha256');
const MsSchema = z.int().min(0);

const SourceSchema = z.strictObject({
  /** The page that states the licence (opened and checked by hand). */
  pageUrl: z.url(),
  /** Direct download of the original file. */
  downloadUrl: z.url(),
  /** A pinned copy of the same bytes (Wayback Machine `id_` snapshot), tried second. */
  mirrorUrl: z.url().optional(),
  licence: z.literal('CC0-1.0'),
  licenceUrl: z.literal('https://creativecommons.org/publicdomain/zero/1.0/'),
  /** What the page says, quoted, so a reviewer can re-check it. */
  licenceProof: z.string().min(1),
  /** When the page and file were checked (YYYY-MM-DD). */
  retrieved: z.iso.date(),
  sha256: Sha256Schema,
  bytes: z.int().positive(),
  extension: z.enum(['.wav', '.mp3', '.ogg', '.flac']),
});

/** How the original is cut: a section, looped `repeat` times first when the file is a short loop. */
const CutSchema = z.strictObject({
  startMs: MsSchema,
  repeat: z.int().min(1).max(8).default(1),
  fadeInMs: z.int().min(0).max(5000),
  fadeOutMs: z.int().min(0).max(10_000),
});

const MusicTrackSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'kebab-case'),
  title: z.string().min(1),
  author: z.string().min(1),
  moods: z.array(z.enum(MUSIC_MOODS)).min(1),
  /** clone's tempo estimate on the processed section, refined by `scripts/measure-beats.ts`. */
  bpm: z.number().min(40).max(220),
  /** Set when the beat could just as well be felt at half or double this tempo. */
  bpmAlternatives: z.array(z.number().min(20).max(400)).default([]),
  /** clone's periodicity, 0–1: under 0.3 there is no clear beat and `bpm` is a guess. */
  tempoConfidence: z.number().min(0).max(1),
  /**
   * First beat in the processed file, under one beat long: with `bpm` it places every beat
   * (`musicBeatTimes`). Measured by `scripts/measure-beats.ts` (clone's `measureBeatGrid`).
   */
  firstBeatMs: MsSchema.max(5000),
  /**
   * How clearly the grid stands out (comb score over the mean onset, same script); under
   * CLEAR_BEAT_STRENGTH the beats are a guess and accents do not snap to them.
   */
  beatStrength: z.number().min(0).max(20).optional(),
  energy: z.enum(['low', 'medium', 'high']),
  vocals: z.boolean(),
  /** Length of the processed file. */
  durationMs: z.int().min(10_000).max(180_000),
  /** One line on what it sounds like and what it suits. */
  note: z.string().min(1),
  source: SourceSchema,
  cut: CutSchema,
});

/** Shared by every track; changing it changes every processed file. */
const MusicProcessingSchema = z.strictObject({
  sampleRate: z.literal(48_000),
  channels: z.literal(2),
  codec: z.literal('flac'),
  extension: z.literal('.flac'),
  /** Integrated loudness each track is brought to (the reel mix sets the final level). */
  loudnessLufs: z.number().min(-30).max(-10),
  /** Gain stops early rather than push the true peak over this. */
  truePeakDb: z.number().max(0),
  /** How far the processed length may be from `durationMs`. */
  durationToleranceMs: z.int().min(0).max(1000),
  /** How far the processed loudness may be from the level the gain aimed at. */
  loudnessToleranceLu: z.number().min(0).max(3),
});

export const MusicCatalogSchema = z
  .strictObject({
    version: z.literal(1),
    processing: MusicProcessingSchema,
    tracks: z.array(MusicTrackSchema).min(1),
  })
  .refine((catalog) => new Set(catalog.tracks.map((t) => t.id)).size === catalog.tracks.length, {
    error: 'track ids must be unique',
    path: ['tracks'],
  });

export type MusicTrack = z.infer<typeof MusicTrackSchema>;
export type MusicProcessing = z.infer<typeof MusicProcessingSchema>;
export type MusicCatalog = z.infer<typeof MusicCatalogSchema>;
export type MusicMood = (typeof MUSIC_MOODS)[number];

const UNREADABLE_HINT =
  'Reinstall Reelsmith; packages/encode/assets/music/index.json ships with it.';

/** Parses `index.json` text; any problem is MUSIC_INDEX_UNREADABLE with the first issue. */
export function parseMusicCatalog(text: string): Result<MusicCatalog, EngineError> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return err(
      engineError('MUSIC_INDEX_UNREADABLE', 'The music index is not valid JSON.', UNREADABLE_HINT),
    );
  }
  const parsed = MusicCatalogSchema.safeParse(json);
  if (parsed.success) return ok(parsed.data);
  const [first] = parsed.error.issues;
  const where = first === undefined ? '' : ` at ${first.path.join('.')}: ${first.message}`;
  return err(
    engineError('MUSIC_INDEX_UNREADABLE', `The music index is invalid${where}.`, UNREADABLE_HINT),
  );
}

/** The track with this id, or MUSIC_TRACK_NOT_FOUND with a did-you-mean and the known ids. */
export function findMusicTrack(
  catalog: MusicCatalog,
  trackId: string,
): Result<MusicTrack, EngineError> {
  const track = catalog.tracks.find((t) => t.id === trackId);
  if (track !== undefined) return ok(track);
  const ids = catalog.tracks.map((t) => t.id);
  const near = closestKey(trackId, ids);
  const guess = near === undefined ? '' : ` Did you mean "${near}"?`;
  return err(
    engineError(
      'MUSIC_TRACK_NOT_FOUND',
      `There is no music track "${trackId}".${guess}`,
      `Known tracks: ${ids.join(', ')}.`,
    ),
  );
}
