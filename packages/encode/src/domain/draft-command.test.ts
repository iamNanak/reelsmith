import { describe, expect, it } from 'vitest';
import {
  draftEncoderCommand,
  draftSize,
  draftVideoFilters,
  FRAGMENTED_MP4_ARGS,
} from './draft-command.js';
import { filter } from './filter-graph.js';
import { REQUIRED_FILTERS } from './toolchain.js';

const spec = {
  size: { width: 1080, height: 1920 },
  out: { width: 540, height: 960 },
  rate: { num: 15, den: 1 },
  encoder: 'h264_videotoolbox',
  partPath: '/d/v.mp4.part',
} as const;

/** Filter names in a -filter_complex text: pad labels dropped, split on unescaped , and ;. */
function filterNames(graph: string): string[] {
  return graph
    .split(/(?<!\\)[;,]/)
    .map((part) => part.replace(/\[[^\]]*\]/g, '').split('=')[0] ?? '');
}

describe('draftSize', () => {
  it('scales each side to an even number of pixels', () => {
    expect(draftSize({ width: 1080, height: 1920 }, 0.5)).toEqual({ width: 540, height: 960 });
    expect(draftSize({ width: 1920, height: 1080 }, 0.25)).toEqual({ width: 480, height: 270 });
    expect(draftSize({ width: 1080, height: 1350 }, 0.25)).toEqual({ width: 270, height: 338 });
    expect(draftSize({ width: 1080, height: 1920 }, 1)).toEqual({ width: 1080, height: 1920 });
  });
});

describe('draftVideoFilters', () => {
  it('downscales with area averaging into BT.709 limited 4:2:0', () => {
    expect(draftVideoFilters({ width: 540, height: 960 })).toEqual([
      filter('scale', {
        w: 540,
        h: 960,
        flags: 'area',
        out_color_matrix: 'bt709',
        out_range: 'tv',
      }),
      filter('format', ['yuv420p']),
    ]);
  });
});

describe('draftEncoderCommand', () => {
  const args = draftEncoderCommand(spec);
  const graph = args[args.indexOf('-filter_complex') + 1] ?? '';

  it('reads canvas-size RGBA from stdin and writes no sound', () => {
    expect(args.slice(args.indexOf('-f'), args.indexOf('pipe:0') + 1)).toEqual([
      ...['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '1080x1920', '-framerate', '15/1'],
      ...['-i', 'pipe:0'],
    ]);
    expect(args).toContain('-an');
  });

  it('writes a fragmented MP4 that Media Source Extensions can append', () => {
    expect(FRAGMENTED_MP4_ARGS).toEqual([
      ...['-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4'],
    ]);
    expect(args.slice(-5)).toEqual([...FRAGMENTED_MP4_ARGS, '/d/v.mp4.part']);
  });

  it('escapes the draft graph as one chain into [draft_video]', () => {
    expect(graph).toBe(
      '[0:v:0]scale=w=540:h=960:flags=area:out_color_matrix=bt709:out_range=tv,format=yuv420p[draft_video]',
    );
    expect(args[args.indexOf('-map') + 1]).toBe('[draft_video]');
  });

  it('uses only toolchain-checked filters', () => {
    const allowed = new Set<string>([...REQUIRED_FILTERS, 'format']);
    const names = filterNames(graph);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(allowed).toContain(name);
  });
});
