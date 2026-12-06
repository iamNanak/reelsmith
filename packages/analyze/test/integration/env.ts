// What the integration tests need from this machine: binaries, models and golden clips.
// Every suite skips itself when something is missing.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findBinary } from '../../src/adapters/node-process.adapter.js';

export const repoRoot = resolve(import.meta.dirname, '../../../..');
export const modelsDir = process.env.REELSMITH_MODELS_DIR ?? join(repoRoot, 'models');
export const clipsDir = join(repoRoot, 'tests/golden/clips');

export const bin = {
  ffprobe: await findBinary('ffprobe'),
  ffmpeg: await findBinary('ffmpeg'),
  whisperCli: await findBinary('whisper-cli'),
  vadTool: await findBinary('whisper-vad-speech-segments'),
};

export function model(file: string): string | undefined {
  const path = join(modelsDir, file);
  return existsSync(path) ? path : undefined;
}

export function clip(id: string, ext: string): string | undefined {
  const path = join(clipsDir, id, `clip.${ext}`);
  return existsSync(path) ? path : undefined;
}
