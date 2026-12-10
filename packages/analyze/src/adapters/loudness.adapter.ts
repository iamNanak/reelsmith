import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, ok } from '@reelsmith/schema';
import type { ProcessRunner } from '@reelsmith/platform';
import {
  createLoudnessMeter,
  LOUDNESS_FILE,
  LOUDNESS_SAMPLE_RATE,
  LOUDNESS_STEP_MS,
  loudnessArgs,
  LoudnessFileSchema,
  type LoudnessFile,
} from '../domain/loudness.js';
import type { LoudnessDecoder, LoudnessStore } from '../ports/loudness.port.js';
import { readJson } from './shots.adapter.js';
import { FFMPEG_INSTALL, isFile, toolError } from './tool-error.js';

/** Samples from a byte stream whose chunks may split a sample; keeps the odd byte for later. */
function sampleReader() {
  let carry: Uint8Array = new Uint8Array(0);
  return (chunk: Uint8Array): Int16Array => {
    const bytes = new Uint8Array(carry.length + chunk.length);
    bytes.set(carry);
    bytes.set(chunk, carry.length);
    const even = bytes.length - (bytes.length % 2);
    carry = bytes.slice(even);
    return new Int16Array(bytes.buffer, 0, even / 2);
  };
}

/** One ffmpeg pass to 8 kHz mono PCM, streamed through the meter (memory stays flat). */
export function createFfmpegLoudnessDecoder(deps: {
  runner: ProcessRunner;
  ffmpeg?: string;
}): LoudnessDecoder {
  const ffmpeg = deps.ffmpeg ?? 'ffmpeg';
  return {
    async decode({ input, signal }) {
      if (!(await isFile(input))) {
        return err(engineError('CLIP_NOT_FOUND', `No file at ${input}.`, 'Check the path.'));
      }
      const child = deps.runner.spawn(
        { file: ffmpeg, args: loudnessArgs(input) },
        signal ? { signal } : {},
      );
      const meter = createLoudnessMeter({
        sampleRate: LOUDNESS_SAMPLE_RATE,
        stepMs: LOUDNESS_STEP_MS,
      });
      const samples = sampleReader();
      for await (const chunk of child.stdout) meter.push(samples(chunk as Uint8Array));
      const done = await child.done();
      if (done.ok) return ok(meter.finish());
      return err(
        toolError(done.error, {
          tool: 'ffmpeg',
          install: FFMPEG_INSTALL,
          exitCode: 'INPUT_CORRUPT',
          exitMessage: 'ffmpeg could not read the audio.',
        }),
      );
    },
  };
}

/** loudness.json (written atomically) and audio.wav in the analysis folder. */
export function createFsLoudnessStore(): LoudnessStore {
  return {
    async load(dir) {
      const parsed = LoudnessFileSchema.safeParse(await readJson(join(dir, LOUDNESS_FILE)));
      return parsed.success ? parsed.data : undefined;
    },
    async save(dir: string, file: LoudnessFile) {
      await mkdir(dir, { recursive: true });
      const path = join(dir, LOUDNESS_FILE);
      const temp = `${path}.${String(process.pid)}.tmp`;
      await writeFile(temp, JSON.stringify(file));
      await rename(temp, path);
    },
    analysisAudio: async (dir) => {
      const wav = join(dir, 'audio.wav');
      return (await isFile(wav)) ? wav : undefined;
    },
  };
}

/** Loudness files kept in memory, keyed by folder; `audio` names folders with an audio.wav. */
export function createMemoryLoudnessStore(
  audio: readonly string[] = [],
): LoudnessStore & { readonly saved: Map<string, LoudnessFile> } {
  const saved = new Map<string, LoudnessFile>();
  return {
    saved,
    load: (dir) => Promise.resolve(saved.get(dir)),
    save: (dir, file) => {
      saved.set(dir, structuredClone(file));
      return Promise.resolve();
    },
    analysisAudio: (dir) =>
      Promise.resolve(audio.includes(dir) ? join(dir, 'audio.wav') : undefined),
  };
}
