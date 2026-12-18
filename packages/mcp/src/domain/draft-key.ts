import type { Canvas, EditPlan, TimelineSegment } from '@reelsmith/schema';
import type { DraftScale, DraftStride } from './draft-window.js';
import { canonicalJson } from './plan-input.js';
import type { RenderLook } from './render-look.js';
import type { RenderOptions, VoiceRequest } from './render-options.js';

/** Bump when the draft files' format changes, so old drafts are never served. */
export const DRAFT_FORMAT = 1;

/** Stamps of the files a window's pixels read besides the clip (DraftInputs, FileInspector). */
export interface DraftFiles {
  /** The style folder's template files. */
  readonly style: string;
  /** The analysis's shots.json: caption pages break at shots. */
  readonly shots: string;
  /** Each B-roll file as `<path> <size>:<mtime>` (or `<path> missing`). */
  readonly broll: readonly string[];
  /** The music's beat facts (DraftInputs.beatsStamp): visuals land on its beats. Absent without music. */
  readonly beats?: string;
}

/**
 * Everything a draft window's pixels depend on. `engine` is DRAFT_FORMAT plus the MCP build's
 * file time, so an engine change never serves an old draft; `clipSha` is the analysed clip.
 */
export function videoKeyText(k: {
  plan: EditPlan;
  canvas: Canvas;
  look: RenderLook;
  options: RenderOptions;
  startMs: number;
  endMs: number;
  stride: DraftStride;
  scale: DraftScale;
  engine: string;
  clipSha: string;
  files: DraftFiles;
}): string {
  // Named fields only: a caller's object may carry more (planId, audio) that must not count.
  const { plan, canvas, look, options, startMs, endMs, stride, scale, engine, clipSha, files } = k;
  const window = { options, startMs, endMs, stride, scale };
  const fields = { plan, canvas, look, ...window, engine, clipSha, files };
  return canonicalJson({ kind: 'draft-video', format: DRAFT_FORMAT, ...fields });
}

/**
 * Everything the reel's audio master depends on, and nothing else: the kept segments, the
 * plan's sounds, the B-roll (its entry sounds), the style (which sounds it picks) and the
 * voice options. A caption or visual edit keeps the same master.
 */
export function audioKeyText(k: {
  segments: readonly TimelineSegment[];
  audio: EditPlan['audio'];
  broll: EditPlan['broll'];
  styleId: string;
  /** The style folder's stamp (DraftFiles.style): it picks the B-roll entry sounds. */
  styleFiles: string;
  /** The B-roll files' stamps: their entry sounds are part of the mix. */
  brollFiles: readonly string[];
  /** DraftInputs.soundsStamp: the music file and the sound effects. */
  sounds: string;
  voice: VoiceRequest | undefined;
  engine: string;
  clipSha: string;
}): string {
  const { segments, audio, broll, styleId, styleFiles, brollFiles, sounds, voice } = k;
  const fields = { segments, audio, broll, styleId, styleFiles, brollFiles, sounds, voice };
  const build = { engine: k.engine, clipSha: k.clipSha };
  return canonicalJson({ kind: 'draft-audio', format: DRAFT_FORMAT, ...fields, ...build });
}

export const draftName = {
  video: (hex: string): string => `v-${hex.slice(0, 24)}.mp4`,
  audio: (hex: string): string => `a-${hex.slice(0, 24)}.m4a`,
};
