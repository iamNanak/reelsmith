import { describe, expect, it } from 'vitest';
import { frameSpans } from './frame-spans.js';
import { cutEdges, edgeChunks, outputQaArgs } from './output-qa-command.js';

const RATE = { num: 30, den: 1 };
const grid = { rate: RATE, sampleRate: 48_000 };
const segment = (startMs: number, endMs: number) => ({
  sourceStartMs: startMs,
  sourceEndMs: endMs,
  outputStartMs: 0,
});

describe('cutEdges', () => {
  it('gives the 60 ms of source either side of each real cut', () => {
    const plan = frameSpans([segment(0, 3000), segment(5000, 8000)], grid);
    expect(cutEdges(plan.spans, RATE)).toEqual([
      { cutMs: 3000, side: 'out', startSample: 141_120, endSample: 144_000 },
      { cutMs: 3000, side: 'in', startSample: 240_000, endSample: 242_880 },
    ]);
  });

  it('spans that continue the source are one shot; a single span has no cuts', () => {
    expect(cutEdges(frameSpans([segment(0, 2000), segment(2000, 4000)], grid).spans, RATE)).toEqual(
      [],
    );
    expect(cutEdges(frameSpans([segment(0, 2000)], grid).spans, RATE)).toEqual([]);
  });
});

describe('edgeChunks', () => {
  it('covers each window in 480-sample chunks and merges touching ranges', () => {
    const edge = (startSample: number, endSample: number) => ({
      cutMs: 0,
      side: 'in' as const,
      startSample,
      endSample,
    });
    expect(edgeChunks([edge(2880, 5760), edge(960, 2880), edge(48_000, 50_880)])).toEqual([
      [2, 11],
      [100, 105],
    ]);
  });
});

describe('outputQaArgs', () => {
  const base = {
    reelPath: '/r/take1.mp4',
    size: { width: 1080, height: 1920 },
    durationMs: 15_000,
  };

  it('reads only the reel when there are no cuts, bar samples on stdout', () => {
    const args = outputQaArgs(base);
    expect(args.filter((a) => a === '-i')).toHaveLength(1);
    const graph = args[args.indexOf('-filter_complex') + 1] ?? '';
    expect(graph).toContain('blackdetect=d=0.04');
    expect(graph).toContain('scdet=threshold=100,metadata=mode=print:key=lavfi.scd.mafd');
    expect(graph).toContain('silencedetect=n=-50dB:d=1.5');
    expect(graph).toContain('scale=w=270:h=480');
    expect(graph).not.toContain('astats');
    expect(args.slice(-5)).toEqual(['-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']);
  });

  it('adds the source up to just past the last edge, selecting only the edge chunks', () => {
    const edges = [{ cutMs: 3000, side: 'in' as const, startSample: 240_000, endSample: 242_880 }];
    const args = outputQaArgs({ ...base, source: { path: '/c/clip.mov', edges } });
    expect(args.slice(args.indexOf('-t'), args.indexOf('-t') + 4)).toEqual([
      '-t',
      '5.160',
      '-i',
      '/c/clip.mov',
    ]);
    const graph = args[args.indexOf('-filter_complex') + 1] ?? '';
    expect(graph).toContain('aselect=between(n\\,500\\,505)');
    expect(graph).toContain('volumedetect');
  });
});
