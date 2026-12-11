import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { overlayEncoderCommand } from './overlay-command.js';
import type { ProbeFacts, VideoFacts } from './probe-facts.js';
import { verifyOverlay } from './verify-output.js';

const ntsc = { num: 30000, den: 1001 };
const size = canvasSize('9:16');

describe('overlayEncoderCommand', () => {
  it('encodes transparent RGBA to ProRes 4444 with alpha, no sound, on the exact grid', () => {
    const args = overlayEncoderCommand({ size, rate: ntsc, partPath: '/r/take1 overlay.mov.part' });
    const at = (flag: string) => args[args.indexOf(flag) + 1];
    expect(at('-pix_fmt')).toBe('rgba');
    expect(at('-c:v')).toBe('prores_ks');
    expect(at('-profile:v')).toBe('4444');
    expect(at('-r')).toBe('30000/1001');
    expect(at('-filter_complex')).toContain('format=yuva444p10le');
    expect(args).toContain('-an');
    expect(args.slice(-3)).toEqual(['-f', 'mov', '/r/take1 overlay.mov.part']);
    expect(args.join(' ')).not.toMatch(/libx26[45]/);
  });
});

const video: VideoFacts = {
  codec: 'prores',
  width: 1080,
  height: 1920,
  displayWidth: 1080,
  displayHeight: 1920,
  rotation: 0,
  pixFmt: 'yuva444p12le',
  bitDepth: 12,
  avgFrameRate: ntsc,
  rFrameRate: ntsc,
  frameCount: 120,
  durationMs: 4004,
};
const prores: ProbeFacts = { formatName: 'mov,mp4,m4a,3gp,3g2,mj2', durationMs: 4004, video };

describe('verifyOverlay', () => {
  const expected = { frameRate: ntsc, frameCount: 120, size };

  it('accepts ProRes with alpha and no sound', () => {
    expect(verifyOverlay(prores, expected).ok).toBe(true);
  });

  it('rejects a file without alpha or with frames missing', () => {
    const broken = { ...video, pixFmt: 'yuv422p10le', frameCount: 100 };
    const result = verifyOverlay({ ...prores, video: broken }, expected);
    expect(result.ok ? '' : result.error.message).toMatch(/no alpha.*100 frames/);
  });
});
