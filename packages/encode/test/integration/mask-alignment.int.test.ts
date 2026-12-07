import { join } from 'node:path';
import type { Analysis, Timeline } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFfprobeSourceProbe } from '../../src/adapters/ffprobe-source-probe.adapter.js';
import { createNodeOutputFs } from '../../src/adapters/node-output-fs.adapter.js';
import { openSourceFrames, type RgbaFrame } from '../../src/application/open-source-frames.js';
import type { ReelDeps } from '../../src/application/output-checks.js';
import { ffmpegPresent, ffmpegSync, makeTempDir, toolDeps } from './ffmpeg-env.js';

/*
 * The person mask must land on exactly the same output pixels as the picture. Each source
 * shows a white square that moves one step per frame; its mask (a different size, upright,
 * per 0003) has the same square. After cuts and cover fit, alpha must be 255 exactly where
 * the picture is white (±2 px at the edges, from scaling).
 */

const RATE = { num: 30, den: 1 };
const SECONDS = 2;
// Relative to the upright (display) picture, so it survives any scale. Moves 0.4 % per frame.
const SQUARE = 'between(X/W,0.38+0.004*N,0.50+0.004*N)*between(Y/H,0.30,0.55)';

function squareClip(size: string, format: 'yuv420p' | 'gray', after: string[] = []): string {
  const lum = format === 'gray' ? `if(${SQUARE},255,0)` : `if(${SQUARE},235,16)`;
  const chroma = format === 'gray' ? '' : ':cb=128:cr=128';
  return [
    `color=c=black:s=${size}:r=${String(RATE.num)}:d=${String(SECONDS)}`,
    `format=${format}`,
    `geq=lum='${lum}'${chroma}`,
    ...after,
  ].join(',');
}

function analysisFor(path: string): Analysis {
  return {
    version: 1,
    id: 'mask-alignment',
    createdAt: '2026-12-07T00:00:00.000Z',
    media: {
      path,
      sha256: 'b'.repeat(64),
      sizeBytes: 1,
      durationMs: SECONDS * 1000,
      width: 640,
      height: 360,
      rotation: 0,
      fps: 30,
      frameRate: RATE,
      isVfr: false,
      hasAudio: false,
      colour: { transfer: 'sdr' },
    },
    transcript: { language: 'en', model: 'none', words: [] },
    speech: [],
    suggestedCuts: [],
    stills: [],
    masks: { person: 'ready' },
  };
}

// Keep 0–0.5 s and 1.0–2.0 s: output frame 15 is source frame 30.
const timeline: Timeline = {
  durationMs: 1500,
  segments: [
    { sourceStartMs: 0, sourceEndMs: 500, outputStartMs: 0 },
    { sourceStartMs: 1000, sourceEndMs: 2000, outputStartMs: 500 },
  ],
  words: [],
};

function deps(): ReelDeps {
  const tools = toolDeps();
  return { ...tools, probe: createFfprobeSourceProbe(tools), fs: createNodeOutputFs() };
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Bounding box of the pixels whose channel `channel` (0 = R, 3 = A) is over 128. */
function boxOf(frame: RgbaFrame, channel: number): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      if ((frame.data[(y * frame.width + x) * 4 + channel] ?? 0) <= 128) continue;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
  }
  return box;
}

const alphaAt = (frame: RgbaFrame, x: number, y: number): number =>
  frame.data[(y * frame.width + x) * 4 + 3] ?? -1;

function expectAligned(frame: RgbaFrame): void {
  const picture = boxOf(frame, 0);
  const mask = boxOf(frame, 3);
  expect(picture.right - picture.left).toBeGreaterThan(50);
  for (const side of ['left', 'top', 'right', 'bottom'] as const) {
    expect(Math.abs(mask[side] - picture[side]), side).toBeLessThanOrEqual(2);
  }
  const midX = Math.round((picture.left + picture.right) / 2);
  const midY = Math.round((picture.top + picture.bottom) / 2);
  expect(alphaAt(frame, midX, midY)).toBe(255);
  expect(alphaAt(frame, Math.max(0, picture.left - 20), midY)).toBe(0);
}

const CASES = [
  { name: '16:9', source: '640x360', mask: '480x270', rotate: false },
  { name: '9:16', source: '360x640', mask: '270x480', rotate: false },
  { name: '9:16 stored sideways (rotation 90)', source: '360x640', mask: '270x480', rotate: true },
] as const;

describe.skipIf(!ffmpegPresent)('person mask alignment (real ffmpeg)', () => {
  let temp: Awaited<ReturnType<typeof makeTempDir>>;

  beforeAll(async () => {
    temp = await makeTempDir();
  });

  afterAll(async () => {
    await temp.cleanup();
  });

  it.each(CASES)('alpha matches the picture for a $name source', async (c) => {
    const tag = c.name.replace(/\W+/g, '-');
    const clip = join(temp.dir, `${tag}.mkv`);
    const mask = join(temp.dir, `${tag}-mask.mkv`);
    // A sideways phone clip: pixels stored turned clockwise, display matrix turns them back.
    const stored = c.rotate ? squareClip(c.source, 'yuv420p', ['transpose=clock']) : undefined;
    if (stored === undefined) {
      ffmpegSync(['-f', 'lavfi', '-i', squareClip(c.source, 'yuv420p'), '-c:v', 'ffv1', clip]);
    } else {
      const raw = join(temp.dir, `${tag}-raw.mkv`);
      ffmpegSync(['-f', 'lavfi', '-i', stored, '-c:v', 'ffv1', raw]);
      ffmpegSync(['-display_rotation:v:0', '90', '-i', raw, '-c', 'copy', clip]);
    }
    ffmpegSync(['-f', 'lavfi', '-i', squareClip(c.mask, 'gray'), '-c:v', 'ffv1', mask]);

    const source = openSourceFrames(deps(), {
      analysis: analysisFor(clip),
      timeline,
      maskPath: mask,
    });
    if (!source.ok) throw new Error(source.error.message);
    let index = 0;
    for await (const frame of source.value.frames()) {
      if (index === 0 || index === 15 || index === 44) expectAligned(frame);
      index += 1;
    }
    expect(index).toBe(45);
  });
});
