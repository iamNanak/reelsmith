import { describe, expect, it } from 'vitest';
import { engineError } from './engine-error.js';
import { RenderReportSchema } from './engine-report.js';

describe('engineError', () => {
  it('omits hint when not given', () => {
    expect(engineError('TOOL_MISSING', 'ffmpeg not found')).toEqual({
      code: 'TOOL_MISSING',
      message: 'ffmpeg not found',
    });
  });

  it('keeps hint when given', () => {
    expect(engineError('TOOL_MISSING', 'ffmpeg not found', 'brew install ffmpeg').hint).toBe(
      'brew install ffmpeg',
    );
  });
});

describe('RenderReportSchema', () => {
  const report = {
    version: 1,
    outputPath: '/Users/me/Movies/Reelsmith/take1.mp4',
    durationMs: 5800,
    frameRate: { num: 30, den: 1 },
    frames: 174,
    captionEvents: [{ word: 3, text: 'I', startMs: 1500, endMs: 1650 }],
    cueEvents: [{ slot: 'featured', id: 'f1', startMs: 2650, endMs: 3900 }],
    stageMs: { render: 4000, encode: 4100 },
    issues: [],
  };

  it('accepts a full report', () => {
    expect(RenderReportSchema.safeParse(report).success).toBe(true);
  });

  it('rejects unknown keys', () => {
    expect(RenderReportSchema.safeParse({ ...report, extra: 1 }).success).toBe(false);
  });

  it('rejects a caption event that ends before it starts', () => {
    const bad = { ...report, captionEvents: [{ word: 3, text: 'I', startMs: 10, endMs: 5 }] };
    expect(RenderReportSchema.safeParse(bad).success).toBe(false);
  });
});
