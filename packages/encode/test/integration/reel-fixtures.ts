import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Analysis } from '@reelsmith/schema';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { createFolderAssetLibrary } from '../../src/adapters/folder-asset-library.adapter.js';
import { createNodeOutputFs } from '../../src/adapters/node-output-fs.adapter.js';
import type { EncoderDeps } from '../../src/application/output-checks.js';
import type { AssetLibrary } from '../../src/ports/asset-library.port.js';
import { encoders, ffmpegSync, ffprobeJson, toolDeps } from './ffmpeg-env.js';

/** Shared setup for the canvas, grade and SFX integration tests. */

export function reelDeps(assets: AssetLibrary = createFolderAssetLibrary()): EncoderDeps {
  const tools = toolDeps();
  const probe = createFfprobeSourceProbe(tools);
  return { ...tools, probe, fs: createNodeOutputFs(), assets, encoders };
}

export interface ClipShape {
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  readonly hasAudio: boolean;
  readonly rate: { readonly num: number; readonly den: number };
}

export function analysisOf(path: string, clip: ClipShape): Analysis {
  return {
    version: 1,
    id: 'synthetic',
    createdAt: '2026-12-07T00:00:00.000Z',
    media: {
      path,
      sha256: 'c'.repeat(64),
      sizeBytes: 1,
      durationMs: clip.seconds * 1000,
      width: clip.width,
      height: clip.height,
      rotation: 0,
      fps: clip.rate.num / clip.rate.den,
      frameRate: clip.rate,
      isVfr: false,
      hasAudio: clip.hasAudio,
      colour: { transfer: 'sdr' },
    },
    transcript: { language: 'en', model: 'none', words: [] },
    speech: clip.hasAudio ? [{ startMs: 0, endMs: clip.seconds * 1000 }] : [],
    suggestedCuts: [],
    stills: [],
    masks: { person: 'ready' },
  };
}

interface Stream {
  codec_type: string;
  width?: number;
  height?: number;
  nb_frames?: string;
}

export function videoFacts(path: string): { width: number; height: number; frames: number } {
  const { streams } = ffprobeJson(path) as { streams: Stream[] };
  const video = streams.find((s) => s.codec_type === 'video');
  if (video === undefined) throw new Error('no video stream');
  return { width: video.width ?? 0, height: video.height ?? 0, frames: Number(video.nb_frames) };
}

/**
 * When REELSMITH_KEEP_RENDERS names a folder, copies a render there and writes a PNG still
 * of it at `atSeconds` (for PR stills). Otherwise does nothing.
 */
export function keepRender(path: string, name: string, atSeconds = 1): void {
  const dir = process.env.REELSMITH_KEEP_RENDERS;
  if (dir === undefined || dir === '') return;
  mkdirSync(dir, { recursive: true });
  copyFileSync(path, join(dir, `${name}.mp4`));
  ffmpegSync(['-ss', String(atSeconds), '-i', path, '-frames:v', '1', join(dir, `${name}.png`)]);
}
