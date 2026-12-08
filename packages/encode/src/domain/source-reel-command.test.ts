import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import type { FrameSpanPlan } from './frame-spans.js';
import type { ProbeFacts } from './probe-facts.js';
import { buildSourceReelCommand, progressPercent } from './source-reel-command.js';

const ntsc = { num: 30000, den: 1001 };
const mac = { video: 'h264_videotoolbox', audio: 'aac_at' } as const;

const source: ProbeFacts = {
  formatName: 'matroska,webm',
  durationMs: 10_000,
  video: {
    codec: 'vp9',
    width: 1280,
    height: 720,
    displayWidth: 1280,
    displayHeight: 720,
    rotation: 0,
    pixFmt: 'yuv420p',
    bitDepth: 8,
    colorSpace: 'bt709',
  },
  audio: { codec: 'opus', sampleRate: 48000, channels: 2 },
};

const plan: FrameSpanPlan = {
  spans: [
    { startFrame: 0, endFrame: 60, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 96_096 },
  ],
  frameCount: 60,
  sampleCount: 96_096,
};

const loudness = {
  inputI: -21.77,
  inputTp: -20.89,
  inputLra: 3.4,
  inputThresh: -31.77,
  targetOffset: -0.03,
};

function command(overrides: Partial<{ inputI: number }> = {}) {
  return buildSourceReelCommand({
    audio: { sourcePath: '/clips/take 1.webm', sourceHasAudio: true, plan },
    source,
    rate: ntsc,
    size: canvasSize('9:16'),
    loudness: { ...loudness, ...overrides },
    partPath: '/out/reel.mp4.part',
    encoders: mac,
  });
}

describe('buildSourceReelCommand', () => {
  it('reads the source, maps the graph outputs and writes the .part file', () => {
    const { args } = command();
    expect(args.slice(0, 9)).toEqual([
      ...['-hide_banner', '-nostdin', '-nostats', '-progress', 'pipe:2', '-y'],
      ...['-i', '/clips/take 1.webm', '-filter_complex'],
    ]);
    expect(args).toContain('[video0]');
    expect(args).toContain('[reel_audio]');
    expect(args.at(-1)).toBe('/out/reel.mp4.part');
    expect(args).toContain('h264_videotoolbox');
    expect(args).toContain('aac_at');
  });

  it('normalises loudness with the measured values', () => {
    const graph = command().args[command().args.indexOf('-filter_complex') + 1] ?? '';
    expect(graph).toContain('loudnorm=I=-14');
    expect(graph).toContain('measured_I=-21.77');
    expect(graph).toMatch(/asetpts=N\/SR\/TB\[reel_audio\]$/);
  });

  it('passes silence through unchanged', () => {
    const graph = command({ inputI: -Infinity }).args;
    const text = graph[graph.indexOf('-filter_complex') + 1] ?? '';
    expect(text).not.toContain('loudnorm');
    expect(text).toMatch(/anull\[reel_audio\]$/);
  });

  it('refuses a source without video (a bug: callers check first)', () => {
    expect(() =>
      buildSourceReelCommand({
        audio: { sourcePath: '/a.wav', sourceHasAudio: true, plan },
        source: { formatName: 'wav', durationMs: 1000 },
        rate: ntsc,
        size: canvasSize('9:16'),
        loudness,
        partPath: '/out/x.part',
        encoders: mac,
      }),
    ).toThrow(/no video/);
  });
});

describe('buildSourceReelCommand when the audio outlasts the video', () => {
  it('holds the last picture with tpad, like frame mode', () => {
    const { args } = buildSourceReelCommand({
      audio: { sourcePath: '/clips/a.webm', sourceHasAudio: true, plan },
      source,
      rate: ntsc,
      size: canvasSize('9:16'),
      loudness,
      partPath: '/out/reel.mp4.part',
      holdFrames: 3,
      encoders: mac,
    });
    expect(args.join(' ')).toContain('fps=30000/1001,tpad=stop_mode=clone:stop=3,select=');
  });

  it('adds nothing when no frames need holding', () => {
    expect(command().args.join(' ')).not.toContain('tpad');
  });
});

describe('buildSourceReelCommand with a reframe path (source mode follows the face too)', () => {
  const reframe = {
    scaled: { width: 3414, height: 1920 },
    start: { x: 300, y: 0 },
    moves: [{ startFrame: 20, frames: 0, dx: 400, dy: 0 }],
  };
  const graphOf = (args: readonly string[]): string =>
    args[args.indexOf('-filter_complex') + 1] ?? '';

  it('crops along the path, with the same expression as frame mode', () => {
    const { args } = buildSourceReelCommand({
      audio: { sourcePath: '/clips/a.webm', sourceHasAudio: true, plan },
      source,
      rate: ntsc,
      size: canvasSize('9:16'),
      loudness,
      partPath: '/out/reel.mp4.part',
      encoders: mac,
      reframe,
    });
    expect(graphOf(args)).toContain(
      'scale=w=3414:h=1920:flags=lanczos,' +
        'crop=w=1080:h=1920:x=2*floor((300+400*gte(n\\,20))/2):y=0,setsar=1,format=yuv420p',
    );
  });

  it('keeps the fixed centre crop without one', () => {
    expect(graphOf(command().args)).toContain(
      'scale=w=3414:h=1920:flags=lanczos,crop=w=1080:h=1920:x=1167:y=0,setsar=1,format=yuv420p',
    );
  });
});

describe('progressPercent', () => {
  it('reads frame lines from -progress output', () => {
    expect(progressPercent('frame=30', 60)).toBe(50);
    expect(progressPercent('frame=90', 60)).toBe(100);
    expect(progressPercent('fps=25.0', 60)).toBeUndefined();
    expect(progressPercent('frame=1', 0)).toBeUndefined();
  });
});
