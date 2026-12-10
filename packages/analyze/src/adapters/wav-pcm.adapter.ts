import { readFile, rm, writeFile } from 'node:fs/promises';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { Pcm } from '../domain/pcm.js';
import type { PcmFiles } from '../ports/media.port.js';

const HEADER_BYTES = 44;

/** 16-bit mono WAV files on disk (the format the audio extractor writes). */
export function createWavPcmFiles(): PcmFiles {
  return {
    async read({ path }) {
      const bytes = await readFile(path).catch(() => undefined);
      return bytes === undefined ? err(unreadable(path, 'missing')) : parseWav(bytes, path);
    },
    async write({ path, pcm }) {
      await writeFile(path, wavBytes(pcm));
      return ok(undefined);
    },
    async remove({ path }) {
      await rm(path, { force: true });
    },
  };
}

function unreadable(path: string, why: string): EngineError {
  return engineError('TRANSCRIBE_FAILED', `Could not read the audio at ${path} (${why}).`);
}

/** Walks the RIFF chunks for `fmt ` and `data`; ffmpeg adds a LIST chunk in between. */
export function parseWav(bytes: Uint8Array, path = 'audio'): Result<Pcm, EngineError> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < HEADER_BYTES || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    return err(unreadable(path, 'not a WAV file'));
  }
  let sampleRate: number | undefined;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'fmt ') sampleRate = formatRate(view, at);
    if (tag(at) === 'data' && sampleRate !== undefined) {
      return sampleRate > 0
        ? ok({ sampleRate, samples: dataSamples(bytes, { at, size }) })
        : err(unreadable(path, 'not 16-bit mono PCM'));
    }
    at += 8 + size + (size % 2);
  }
  return err(unreadable(path, 'no audio data'));
}

/** The sample rate of a 16-bit mono PCM `fmt ` chunk; 0 for any other format. */
function formatRate(view: DataView, at: number): number {
  const pcm = view.getUint16(at + 8, true) === 1;
  const mono = view.getUint16(at + 10, true) === 1;
  const bits16 = view.getUint16(at + 22, true) === 16;
  return pcm && mono && bits16 ? view.getUint32(at + 12, true) : 0;
}

function dataSamples(bytes: Uint8Array, chunk: { at: number; size: number }): Int16Array {
  const end = Math.min(bytes.length, chunk.at + 8 + chunk.size);
  const data = bytes.slice(chunk.at + 8, end - ((end - chunk.at - 8) % 2));
  return new Int16Array(data.buffer, data.byteOffset, data.length / 2);
}

/** A canonical 44-byte header, then the samples (little-endian, as on every platform we ship). */
export function wavBytes(pcm: Pcm): Uint8Array {
  const dataBytes = pcm.samples.length * 2;
  const out = new Uint8Array(HEADER_BYTES + dataBytes);
  const view = new DataView(out.buffer);
  const put = (at: number, text: string) => {
    for (let k = 0; k < 4; k++) out[at + k] = text.charCodeAt(k);
  };
  put(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, pcm.sampleRate, true);
  view.setUint32(28, pcm.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, 'data');
  view.setUint32(40, dataBytes, true);
  out.set(new Uint8Array(pcm.samples.buffer, pcm.samples.byteOffset, dataBytes), HEADER_BYTES);
  return out;
}
