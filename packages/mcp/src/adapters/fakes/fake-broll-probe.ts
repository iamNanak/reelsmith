import { engineError, err, ok } from '@reelsmith/schema';
import type { BrollMedia, BrollProbe } from '../../ports/broll-probe.port.js';

const VIDEO = /\.(mp4|mov|m4v)$/i;
const GIF = /\.gif$/i;
const HEIC = /\.(heic|heif)$/i;

/**
 * Sorts files by extension, without reading them: a video is 1920×1080, 5 s at 30 fps, a GIF an
 * animated 480×480 clip of 1 s at 10 fps, anything else a 1080×1920 picture. A HEIC is BROLL_HEIC_UNSUPPORTED off macOS (`os`, default darwin), as
 * encode answers on Windows and Linux.
 */
export function createFakeBrollProbe(options: { os?: NodeJS.Platform } = {}): BrollProbe {
  const os = options.os ?? 'darwin';
  return {
    probe: (req) => {
      if (HEIC.test(req.path) && os !== 'darwin') {
        return Promise.resolve(
          err(
            engineError(
              'BROLL_HEIC_UNSUPPORTED',
              `${req.path} is a HEIC picture, which this computer cannot open.`,
              'Save it as JPEG or PNG and use that file.',
            ),
          ),
        );
      }
      return Promise.resolve(ok(mediaFor(req.path)));
    },
  };
}

function mediaFor(path: string): BrollMedia {
  if (VIDEO.test(path)) {
    const fps = { num: 30, den: 1 };
    return { kind: 'video', path, width: 1920, height: 1080, durationMs: 5000, fps };
  }
  if (GIF.test(path)) {
    const fps = { num: 10, den: 1 };
    return { kind: 'video', path, width: 480, height: 480, durationMs: 1000, fps, animated: true };
  }
  return { kind: 'image', path, width: 1080, height: 1920 };
}
