import { describe, expect, it } from 'vitest';
import { cropBox, FULL_REGION, sourceSizeAt, WIDE_BOX } from '../../src/domain/broll-crop.js';
import type { PixelFrame } from '../../src/domain/broll-qc-pixels.js';
import { pixelQc, type QcSamples } from '../../src/domain/broll-qc.js';
import type { Candidate } from '../../src/domain/broll-research.js';
import { judgeWindow, sampleTimesMs, type Eyes } from '../../src/domain/broll-window.js';

const W = 192;
const H = 108;

interface Look {
  readonly bars?: boolean;
  readonly subtitles?: boolean;
  readonly logo?: boolean;
  readonly invert?: boolean;
}

const inBars = (y: number) => y < 12 || y >= H - 12;
const inSubtitle = (x: number, y: number) => y >= 90 && y < 97 && x > 40 && x < 150;
const inLogo = (x: number, y: number) => x >= 150 && y < 20;

function overlay(look: Look, at: { x: number; y: number; v: number }): number {
  const { x, y } = at;
  if (look.bars === true && inBars(y)) return 4;
  if (look.subtitles === true && inSubtitle(x, y)) return x % 4 < 2 ? 250 : 10;
  if (look.logo === true && inLogo(x, y)) return 60 + (x - 150) * 3;
  return at.v;
}

/** Smooth moving footage, plus whatever overlay the test needs. */
function frame(shift: number, look: Look = {}): PixelFrame {
  const rgb = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const base = 110 + 60 * Math.sin((x + shift) / 5) * Math.cos((y + shift) / 6);
      const v = overlay(look, { x, y, v: base });
      rgb.fill(
        Math.round(look.invert === true ? 255 - v : v),
        (y * W + x) * 3,
        (y * W + x) * 3 + 3,
      );
    }
  }
  return { atMs: shift, width: W, height: H, rgb };
}

function samples(look: Look = {}, cut = false): QcSamples {
  return {
    first: frame(0, look),
    afterFirst: frame(2, cut ? { ...look, invert: true } : look),
    mid: frame(20, look),
    beforeLast: frame(38, look),
    last: frame(40, look),
  };
}

describe('pixelQc', () => {
  it('passes clean moving footage untouched', () => {
    const found = pixelQc(samples(), FULL_REGION);
    expect(found.region).toEqual(FULL_REGION);
    expect(found.trims).toEqual([]);
    expect(found.cutAtStart || found.cutAtEnd).toBe(false);
  });

  it('trims letterbox bars off the top and bottom', () => {
    const found = pixelQc(samples({ bars: true }), FULL_REGION);
    expect(found.trims).toContain('letterbox bars trimmed');
    expect(found.region.y0).toBeGreaterThan(0.1);
    expect(found.region.y1).toBeLessThan(0.9);
  });

  it('crops above burned subtitles', () => {
    const found = pixelQc(samples({ subtitles: true }), FULL_REGION);
    expect(found.trims.join()).toContain('burned text or a banner at y 0.8');
    expect(found.region.y1).toBeLessThan(90 / H);
  });

  it('trims a still corner logo off its side', () => {
    const found = pixelQc(samples({ logo: true }), FULL_REGION);
    expect(found.trims.join()).toContain('top-right corner');
    expect(found.region.x1).toBeLessThan(0.85);
  });

  it('sees a shot change right after the first frame', () => {
    expect(pixelQc(samples({}, true), FULL_REGION).cutAtStart).toBe(true);
  });

  it('sees two shots inside one window', () => {
    const two = { ...samples(), mid: frame(20, { invert: true }) };
    expect(pixelQc(two, FULL_REGION).cutInside).toBe(true);
    expect(pixelQc(samples(), FULL_REGION).cutInside).toBe(false);
  });
});

const candidate: Candidate = {
  id: 'c1',
  beat: 'r1',
  platform: 'youtube',
  source: 'https://youtu.be/abcdefghijk',
  sourceKey: 'youtube:abcdefghijk',
  creator: '@maker',
  title: 'Reveal',
  proves: 'shows it',
  showsClaim: true,
  characters: [],
  use: 'claim',
  flags: [],
  notes: [],
};

const clean: Eyes = {
  logos: false,
  hud: false,
  cursor: false,
  subtitles: false,
  subjectCentred: true,
  showsClaim: true,
};

const findings = {
  region: FULL_REGION,
  trims: [],
  cutAtStart: false,
  cutAtEnd: false,
  cutInside: false,
  detailX: 0.5,
};

function judged(over: Partial<Parameters<typeof judgeWindow>[0]> = {}) {
  return judgeWindow({
    id: 'w1',
    candidate,
    beat: 'r1',
    inSec: 10,
    outSec: 11.5,
    cx: 0.5,
    source: { width: 1920, height: 1080 },
    findings,
    eyes: clean,
    others: [],
    otherCandidates: [candidate],
    ...over,
  });
}

describe('judgeWindow', () => {
  it('cuts wide footage to the 4:3 house box without blowing it up', () => {
    const w = judged();
    expect(w.size).toEqual(WIDE_BOX);
    expect(w.scale).toBe(0.75);
    expect(w.verdict).toBe('pass');
  });

  it('judges a proxy at the height the sections will come down at', () => {
    expect(sourceSizeAt({ width: 640, height: 360 }, 1080)).toEqual({ width: 1920, height: 1080 });
    const box = cropBox({
      source: { width: 1280, height: 720 },
      region: FULL_REGION,
      box: WIDE_BOX,
      cx: 0.5,
    });
    expect(box.scale).toBeCloseTo(1.125, 3);
  });

  it('rejects a crop blown up over 1.3x', () => {
    const w = judged({ source: { width: 480, height: 848 } });
    expect(w.scale).toBeGreaterThan(2);
    expect(w.verdict).toBe('reject');
    expect(w.problems.join()).toContain('over 1.3x');
  });

  it('waits for the agent to look, and rejects what it saw', () => {
    expect(judged({ eyes: undefined }).verdict).toBe('needs-eyes');
    const cursor = judged({ eyes: { ...clean, cursor: true, showsClaim: false } });
    expect(cursor.problems).toEqual([
      'a mouse cursor is in frame',
      'this moment does not show the claimed thing',
    ]);
  });

  it('rejects a shot change at an edge and a repeated moment', () => {
    expect(judged({ findings: { ...findings, cutAtEnd: true } }).verdict).toBe('reject');
    const first = judged();
    const twin = judged({ id: 'w2', beat: 'r3', inSec: 11, outSec: 12, others: [first] });
    expect(twin.problems).toEqual(['repeats the shot in w1 (r1): pick another moment']);
  });

  it('samples first, just after, middle, just before the end, last', () => {
    expect(sampleTimesMs(10, 12)).toEqual([10_000, 10_200, 11_000, 11_800, 11_967]);
  });
});
