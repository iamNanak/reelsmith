import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createNodeProcessRunner, findBinary } from '@reelsmith/platform';
import { engineError, err, ok } from '@reelsmith/schema';
import type { BrollClipRequest, BrollClipSource } from '../../src/ports/broll-clip.port.js';
import type { RgbaImage } from '../../src/ports/surface.port.js';

/**
 * A real-FFmpeg BrollClipSource for render's own tests (render never imports encode, whose
 * openBrollClip mcp wires in production). Cover mode only: FFmpeg decodes the clip from
 * `trimStartMs` on the reel's frame grid, scales it to cover the box and crops it around the
 * focus, and hands raw RGBA frames out. A clip that ends early yields fewer frames; the clip
 * reader (ClipArt) holds the last one, as it does for encode's reader.
 */

export const ffmpegPath = await findBinary('ffmpeg');

function coverFilter(req: BrollClipRequest): string {
  const { width, height } = req.box;
  const fx = req.focus?.x ?? 0.5;
  const fy = req.focus?.y ?? 0.5;
  return [
    `fps=${String(req.rate.num)}/${String(req.rate.den)}`,
    `scale=${String(width)}:${String(height)}:force_original_aspect_ratio=increase`,
    `crop=${String(width)}:${String(height)}:(iw-ow)*${String(fx)}:(ih-oh)*${String(fy)}`,
    'format=rgba',
  ].join(',');
}

function clipArgs(req: BrollClipRequest): string[] {
  return [
    ...['-hide_banner', '-nostdin', '-v', 'error'],
    ...['-ss', (req.trimStartMs / 1000).toFixed(3), '-i', req.path],
    ...['-vf', coverFilter(req), '-frames:v', String(req.frames)],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
  ];
}

export function createFfmpegBrollClips(): BrollClipSource {
  const runner = createNodeProcessRunner();
  return {
    open: (req) => {
      if (ffmpegPath === undefined) return Promise.resolve(err(engineError('TOOL_MISSING', '')));
      if (req.mode !== 'cover') throw new Error('the test clip reader only covers');
      const { width, height } = req.box;
      const stop = new AbortController();
      const reading = runner.spawnFrames(
        { file: ffmpegPath, args: clipArgs(req) },
        { frameBytes: width * height * 4, signal: stop.signal },
      );
      async function* frames(): AsyncGenerator<RgbaImage> {
        for await (const data of reading.frames()) yield { width, height, data };
      }
      const close = async () => {
        stop.abort();
        await reading.done();
      };
      return Promise.resolve(ok({ frames, close }));
    },
  };
}

/**
 * Writes a solid clip whose red channel climbs 4 a frame from 0 (30 fps, `seconds` long)
 * over a fixed green and blue, so a frame shows which clip time it came from.
 */
export function writeRampClip(dir: string, name: string, clip: RampClip): string {
  if (ffmpegPath === undefined) throw new Error('ffmpeg missing');
  const out = join(dir, name);
  const colour = `r='min(250,N*4)':g=${String(clip.green)}:b=${String(clip.blue)}`;
  execFileSync(ffmpegPath, [
    ...['-hide_banner', '-nostdin', '-v', 'error', '-y'],
    ...['-f', 'lavfi', '-i', `color=c=black:s=160x120:r=30:d=${String(clip.seconds)}`],
    ...['-vf', `format=rgb24,geq=${colour}`, '-c:v', 'mpeg4', '-q:v', '1', '-pix_fmt', 'yuv420p'],
    out,
  ]);
  return out;
}

export interface RampClip {
  readonly seconds: number;
  readonly green: number;
  readonly blue: number;
}
