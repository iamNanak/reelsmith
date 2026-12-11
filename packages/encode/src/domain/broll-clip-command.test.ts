import { describe, expect, it } from 'vitest';
import { brollClipCommand, brollClipSize, type BrollClipSpec } from './broll-clip-command.js';
import { colourSteps, type SourceColour } from './colour-steps.js';
import { FilterGraphBuilder } from './filter-graph.js';

const SDR: SourceColour = { matrix: 'bt709', transfer: 'sdr', bitDepth: 8, height: 1080 };
const HLG: SourceColour = { matrix: 'bt2020nc', transfer: 'hlg', bitDepth: 10, height: 1080 };

const spec = (over: Partial<BrollClipSpec> = {}): BrollClipSpec => ({
  path: '/clips/beach.mp4',
  trimStartMs: 0,
  rate: { num: 30, den: 1 },
  frames: 90,
  box: { width: 1080, height: 1920 },
  mode: 'cover',
  loop: false,
  colour: SDR,
  display: { width: 1920, height: 1080 },
  ...over,
});

const graphOf = (args: readonly string[]): string => args[args.indexOf('-vf') + 1] ?? '';
const indexOf = (args: readonly string[], value: string): number => args.indexOf(value);

describe('brollClipCommand', () => {
  it('trim goes before -i as -ss seconds', () => {
    const args = brollClipCommand(spec({ trimStartMs: 1500 }));
    const at = indexOf(args, '-ss');
    expect(args.slice(at, at + 4)).toEqual(['-ss', '1.5', '-i', '/clips/beach.mp4']);
  });

  it('no trim adds no -ss', () => {
    expect(brollClipCommand(spec())).not.toContain('-ss');
  });

  it('loop uses -stream_loop -1 and no -ss', () => {
    const args = brollClipCommand(spec({ loop: true, trimStartMs: 1500 }));
    const at = indexOf(args, '-stream_loop');
    expect(args.slice(at, at + 3)).toEqual(['-stream_loop', '-1', '-i']);
    expect(args).not.toContain('-ss');
  });

  it('always -an and rawvideo rgba to pipe:1 with -frames:v N, video picked by 0:V:0', () => {
    const args = brollClipCommand(spec({ frames: 42 }));
    expect(args).toContain('-an');
    expect(args.slice(indexOf(args, '-map'), indexOf(args, '-map') + 2)).toEqual(['-map', '0:V:0']);
    expect(args.slice(indexOf(args, '-frames:v'), indexOf(args, '-frames:v') + 2)).toEqual([
      '-frames:v',
      '42',
    ]);
    expect(args.slice(-5)).toEqual(['-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
  });

  it('filters on one thread so dithered 10-bit / HDR frames are the same every run', () => {
    const args = brollClipCommand(spec({ frames: 42 }));
    const at = indexOf(args, '-filter_threads');
    expect(args.slice(at, at + 2)).toEqual(['-filter_threads', '1']);
    expect(at).toBeLessThan(indexOf(args, '-vf'));
  });

  it('graph: fps grid, hold, colour steps, cover scale + centre crop, rgba', () => {
    const graph = graphOf(brollClipCommand(spec({ rate: { num: 30000, den: 1001 } })));
    expect(graph).toBe(
      [
        'fps=fps=30000/1001',
        'tpad=stop_mode=clone:stop=-1',
        'scale=w=3414:h=1920:flags=lanczos',
        'crop=w=1080:h=1920:x=1167:y=0',
        'setsar=1',
        'format=rgba',
      ].join(','),
    );
  });

  it('a looping clip gets no tpad hold', () => {
    expect(graphOf(brollClipCommand(spec({ loop: true })))).not.toContain('tpad');
  });

  it('contain scales to fit inside the box with no padding', () => {
    const graph = graphOf(brollClipCommand(spec({ mode: 'contain' })));
    expect(graph).toBe(
      'fps=fps=30/1,tpad=stop_mode=clone:stop=-1,scale=w=1080:h=608:flags=lanczos,setsar=1,format=rgba',
    );
    expect(graph.split(',').map((step) => step.split('=')[0])).not.toContain('pad');
    expect(graph).not.toContain('crop');
  });

  it('focus 0.2,0.8 moves the crop x (wide clip) and y (tall clip)', () => {
    const wide = graphOf(brollClipCommand(spec({ focus: { x: 0.2, y: 0.8 } })));
    // (3414 - 1080) × 0.2 = 466.8 → 466
    expect(wide).toContain('crop=w=1080:h=1920:x=466:y=0');
    const tall = spec({
      box: { width: 400, height: 300 },
      display: { width: 1000, height: 2000 },
      focus: { x: 0.2, y: 0.8 },
    });
    // scale 400×800, (800 - 300) × 0.8 = 400
    expect(graphOf(brollClipCommand(tall))).toContain('crop=w=400:h=300:x=0:y=400');
  });

  it('a path with spaces, unicode and backslashes is one arg and never in the filter string', () => {
    const path = 'C:\\Users\\me\\My Clips\\plage été, 1.mp4';
    const args = brollClipCommand(spec({ path }));
    expect(args[indexOf(args, '-i') + 1]).toBe(path);
    expect(args.filter((arg) => arg.includes('plage'))).toHaveLength(1);
    expect(graphOf(args)).not.toContain('plage');
  });

  it('hdr colour adds the approximate steps before the fit', () => {
    const graph = graphOf(brollClipCommand(spec({ colour: HLG })));
    const steps = new FilterGraphBuilder().chain({ filters: colourSteps(HLG).filters }).build();
    expect(steps).not.toBe('');
    expect(graph).toContain(`tpad=stop_mode=clone:stop=-1,${steps},scale=`);
  });
});

describe('brollClipSize', () => {
  const box = { width: 1080, height: 1920 };

  it('cover is exactly the box', () => {
    expect(brollClipSize({ width: 1920, height: 1080 }, box, 'cover')).toEqual(box);
  });

  it('contain keeps the aspect inside the box, rounded to whole pixels', () => {
    expect(brollClipSize({ width: 1920, height: 1080 }, box, 'contain')).toEqual({
      width: 1080,
      height: 608,
    });
    expect(
      brollClipSize({ width: 180, height: 320 }, { width: 200, height: 200 }, 'contain'),
    ).toEqual({ width: 113, height: 200 });
  });

  it('contain never rounds past the box or down to zero', () => {
    expect(
      brollClipSize({ width: 10000, height: 1 }, { width: 100, height: 100 }, 'contain'),
    ).toEqual({ width: 100, height: 1 });
  });
});
