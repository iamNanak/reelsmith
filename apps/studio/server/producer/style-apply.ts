// A learned style profile (clone_style) as one revise step: caption case and line length, a
// music bed (or none) that fits the tempo, and short camera punches at the creator's cut pace.
import type { Analysis, EditPlan, StyleProfile } from '@reelsmith/schema';
import type { Command } from './edit-agent.port.js';

export interface MusicChoice {
  readonly id: string;
  readonly installed: boolean;
  readonly moods: readonly string[];
}

const PACE_PREFIX = 'pace-';
const PUNCH_MS = 600;
const MAX_PUNCHES = 12;
const FAST_BPM = 110;
const FAST_MOODS = ['upbeat', 'energetic', 'pop', 'happy', 'driving'];
const CALM_MOODS = ['calm', 'chill', 'lofi', 'ambient', 'warm', 'soft'];

function captionTweaks(profile: StyleProfile): Command {
  const perLine = profile.captions.wordsPerLine;
  const tweaks: Record<string, unknown> = { uppercase: profile.captions.case === 'upper' };
  if (perLine === 1) tweaks['lines'] = 'word';
  else if (perLine !== undefined) {
    tweaks['lines'] = { max: 2, chars: Math.min(28, Math.max(8, Math.round(perLine * 5.5))) };
  }
  return { op: 'set_caption_tweaks', tweaks };
}

export function pickTrack(
  tracks: readonly MusicChoice[],
  bpm: number | undefined,
): MusicChoice | undefined {
  const moods = bpm !== undefined && bpm >= FAST_BPM ? FAST_MOODS : CALM_MOODS;
  const installed = tracks.filter((t) => t.installed);
  return installed.find((t) => t.moods.some((m) => moods.includes(m))) ?? installed[0];
}

function musicCommands(req: {
  profile: StyleProfile;
  plan: EditPlan;
  tracks: readonly MusicChoice[];
}): Command[] {
  const { profile, plan } = req;
  if (!profile.music.present) return plan.audio.music === undefined ? [] : [{ op: 'clear_music' }];
  const track = pickTrack(req.tracks, profile.music.bpm);
  if (track === undefined) return [];
  const music = {
    ...(plan.audio.music ?? { id: 'music-1', gainDb: -8, duckDb: 12 }),
    trackId: track.id,
  };
  return [{ op: 'set_music', music }];
}

type Word = Analysis['transcript']['words'][number];

/** Punches on kept words, one per median shot, clear of other camera moves and of cuts. */
function punchCommands(req: {
  profile: StyleProfile;
  plan: EditPlan;
  words: readonly Word[];
}): Command[] {
  const moves = req.plan.camera?.moves ?? [];
  const old = moves.filter((m) => m.id.startsWith(PACE_PREFIX));
  const others = moves.filter((m) => !m.id.startsWith(PACE_PREFIX));
  const every = Math.min(8000, Math.max(1500, req.profile.cuts.medianShotMs));
  const busy = (start: number, end: number) =>
    others.some((m) => m.range.startMs < end && m.range.endMs > start) ||
    req.plan.cuts.some((c) => c.range.startMs < end && c.range.endMs > start);
  const added: Command[] = [];
  let next = every / 2;
  for (const word of req.words) {
    if (added.length >= MAX_PUNCHES || word.range.startMs < next) continue;
    const range = { startMs: word.range.startMs, endMs: word.range.startMs + PUNCH_MS };
    if (busy(range.startMs - 120, range.endMs)) continue;
    const id = `${PACE_PREFIX}${String(added.length + 1)}`;
    added.push({ op: 'add_camera_move', move: { id, range, kind: 'punch' } });
    next = range.startMs + every;
  }
  return [...old.map((m): Command => ({ op: 'remove_camera_move', id: m.id })), ...added];
}

export function styleCommands(req: {
  profile: StyleProfile;
  plan: EditPlan;
  words: readonly Word[];
  tracks: readonly MusicChoice[];
}): Command[] {
  return [captionTweaks(req.profile), ...musicCommands(req), ...punchCommands(req)].slice(0, 30);
}
