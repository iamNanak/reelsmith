import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ok } from '@reelsmith/schema';
import type { PixelFrame } from '../../domain/broll-qc-pixels.js';
import type { FramePixels, SectionDownloader } from '../../ports/broll-research.port.js';

/** A clean wide frame: a lit subject in the middle that drifts with time, no bars or text. */
function fakeFrame(atMs: number, width: number, height = Math.round((width * 9) / 16)): PixelFrame {
  const rgb = new Uint8Array(width * height * 3);
  const drift = Math.round((atMs / 1000) * 4) % 8;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inSubject =
        Math.abs(x - width / 2 - drift) < width / 6 && Math.abs(y - height / 2) < height / 4;
      const v = inSubject ? 200 : 60 + ((x + y + drift * 3) % 40);
      rgb.fill(v, (y * width + x) * 3, (y * width + x) * 3 + 3);
    }
  }
  return { atMs, width, height, rgb };
}

/** Every file is a 1920×1080, 60 s clip of clean fake frames. */
export function createFakeFramePixels(): FramePixels {
  return {
    probe: () => Promise.resolve(ok({ width: 1920, height: 1080, durationMs: 60_000 })),
    read: (req) => Promise.resolve(ok(req.atMs.map((atMs) => fakeFrame(atMs, req.width)))),
  };
}

/** Pretends yt-dlp is installed: records what it was asked and writes a placeholder file. */
export function createFakeDownloader(asked: string[] = []): SectionDownloader {
  return {
    available: () => Promise.resolve(ok({ program: 'yt-dlp', version: 'fake' })),
    command: (item, folder) => ['yt-dlp', item.source, '-o', join(folder, item.fileName)],
    download: async (item, at) => {
      asked.push(item.fileName);
      const path = join(at.folder, `${item.fileName}.mp4`);
      await mkdir(at.folder, { recursive: true });
      await writeFile(path, 'fake video');
      return ok(path);
    },
  };
}
