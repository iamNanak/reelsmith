import { canvasSize, ok, type Analysis, type Timeline } from '@reelsmith/schema';
import type { FrameReading, ProcessRunner } from '@reelsmith/platform';
import { describe, expect, it } from 'vitest';
import { rgbaFrameBytes } from '../domain/canvas.js';
import type { ProbeFacts } from '../domain/probe-facts.js';
import type { AssetLibrary } from '../ports/asset-library.port.js';
import type { OutputFs } from '../ports/output-fs.port.js';
import {
  openSourceFrames,
  type RgbaFrame,
  type SourceFramesRequest,
} from './open-source-frames.js';
import type { ReelDeps } from './output-checks.js';

/*
 * The plan's `reframe` through openSourceFrames: a 1920×1080 clip on a 9:16 canvas, the face
 * on the left third. The default (absent) is pinned to the exact graph encode built before the
 * field existed, so plans without it render byte for byte as before.
 */

const rate = { num: 10, den: 1 };
const FRAMES = 10;
const FRAME_BYTES = rgbaFrameBytes(canvasSize('9:16'));
const analysis = { media: { path: '/c.mp4', frameRate: rate } } as unknown as Analysis;
const timeline: Timeline = {
  durationMs: 1000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 }],
  words: [],
};
const source: ProbeFacts = {
  formatName: 'mov,mp4',
  durationMs: 1000,
  video: {
    codec: 'h264',
    width: 1920,
    height: 1080,
    displayWidth: 1920,
    displayHeight: 1080,
    rotation: 0,
    pixFmt: 'yuv420p',
    bitDepth: 8,
    colorSpace: 'bt709',
    durationMs: 1000,
  },
};
const track = {
  version: 1,
  samples: Array.from({ length: FRAMES }, (_, n) => ({
    atMs: n * 100,
    box: { x: 0.15, y: 0.3, w: 0.1, h: 0.2 },
  })),
};
const TRACK_PATH = '/work/a1/face-track.json';

/** Bar detection's sample run: no frames, so no bars (the graph stays exactly as before). */
const noBars = () =>
  Promise.resolve(ok({ exitCode: 0, stdout: new Uint8Array(0), stderrTail: '' }));

function fakeDeps() {
  const commands: (readonly string[])[] = [];
  const spawnFrames = (cmd: { args: readonly string[] }): FrameReading => {
    commands.push(cmd.args);
    async function* frames() {
      for (let i = 0; i < FRAMES; i += 1) yield await Promise.resolve(new Uint8Array(FRAME_BYTES));
    }
    const done = () => Promise.resolve(ok({ exitCode: 0, stderrTail: '', partialBytes: 0 }));
    return { frames, done };
  };
  const deps: ReelDeps = {
    runner: { spawnFrames, run: noBars } as unknown as ProcessRunner,
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    probe: { probe: () => Promise.resolve(ok(source)) },
    fs: {} as OutputFs,
    assets: {} as AssetLibrary,
    faceTracks: { read: () => Promise.resolve(ok(track)) },
  };
  return { deps, commands };
}

interface Run {
  readonly graph: string;
  readonly args: readonly string[];
  readonly frames: RgbaFrame[];
  readonly warnings: string[];
}

async function run(req: Partial<SourceFramesRequest>): Promise<Run> {
  const { deps, commands } = fakeDeps();
  const warnings: string[] = [];
  const opened = openSourceFrames(deps, {
    analysis,
    timeline,
    ...req,
    onWarning: (w) => warnings.push(w.code),
  });
  if (!opened.ok) throw new Error(opened.error.message);
  const frames: RgbaFrame[] = [];
  for await (const frame of opened.value.frames()) frames.push(frame);
  const args = commands[0] ?? [];
  return { graph: args[args.indexOf('-filter_complex') + 1] ?? '', args, frames, warnings };
}

const GRID = '[0:v:0]fps=fps=10/1,select=between(n\\,0\\,9),setpts=N*1/10/TB,';
const SCALE = 'scale=w=3414:h=1920:flags=lanczos,';
/** The fixed centre crop: (3414 − 1080) / 2 = 1167. */
const CENTRE = 'crop=w=1080:h=1920:x=1167:y=0';
/** The face at x 0.15–0.25: its centre (0.2 × 3414 = 682.8) minus half the canvas, made even. */
const FOLLOW = 'crop=w=1080:h=1920:x=142:y=0';

describe('openSourceFrames default reframe (pinned to the graph before the plan field)', () => {
  it('follows the face track with the same graph as before', async () => {
    const { graph } = await run({ faceTrackPath: TRACK_PATH });

    expect(graph).toBe(`${GRID}${SCALE}${FOLLOW},setsar=1,format=rgba[video0]`);
  });

  it('keeps the same centre-crop graph without a face track', async () => {
    const { graph } = await run({});

    expect(graph).toBe(`${GRID}${SCALE}${CENTRE},setsar=1,format=rgba[video0]`);
  });
});

describe('openSourceFrames with the plan reframe', () => {
  it("builds face's exact args and frames when reframe is absent", async () => {
    const absent = await run({ faceTrackPath: TRACK_PATH });
    const face = await run({ faceTrackPath: TRACK_PATH, reframe: 'face' });

    expect(face.args).toEqual(absent.args);
    expect(face.frames.map((f) => f.crop)).toEqual(absent.frames.map((f) => f.crop));
    expect(absent.frames[0]?.crop).toEqual({ x: 142, y: 0, width: 3414, height: 1920 });
    expect(absent.warnings).toEqual([]);
  });

  it('crops the centre of a 16:9 clip on 9:16 for center, face track or not', async () => {
    const center = await run({ faceTrackPath: TRACK_PATH, reframe: 'center' });

    expect(center.graph).toBe(`${GRID}${SCALE}${CENTRE},setsar=1,format=rgba[video0]`);
    expect(center.frames.every((frame) => frame.crop === undefined)).toBe(true);
    expect(center.warnings).toEqual([]);
  });

  it('warns when face is asked for but there is no face track', async () => {
    for (const req of [{}, { reframe: 'face' as const }]) {
      const fallback = await run(req);

      expect(fallback.graph).toContain(CENTRE);
      expect(fallback.warnings).toEqual(['REFRAME_NO_FACE_TRACK']);
    }
  });
});

describe('openSourceFrames crops up front', () => {
  function opened(req: Partial<SourceFramesRequest>) {
    const { deps, commands } = fakeDeps();
    const probes: string[] = [];
    const counted: ReelDeps = {
      ...deps,
      probe: {
        probe: (path, signal) => {
          probes.push(path);
          return deps.probe.probe(path, signal);
        },
      },
    };
    const source = openSourceFrames(counted, { analysis, timeline, ...req });
    if (!source.ok) throw new Error(source.error.message);
    return { source: source.value, commands, probes };
  }

  it("lists every frame's crop before streaming, the same as the frames carry", async () => {
    const { source, commands, probes } = opened({ faceTrackPath: TRACK_PATH });
    const crops = await source.crops();
    expect(commands).toEqual([]);
    const frames: RgbaFrame[] = [];
    for await (const frame of source.frames()) frames.push(frame);
    expect(crops).toHaveLength(FRAMES);
    expect(crops).toEqual(frames.map((frame) => frame.crop));
    expect(probes).toHaveLength(1);
  });

  it('has no crops for the centre crop', async () => {
    for (const req of [{}, { faceTrackPath: TRACK_PATH, reframe: 'center' as const }]) {
      const { source } = opened(req);
      expect(await source.crops()).toBeUndefined();
    }
  });
});
