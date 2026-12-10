import { parseEditPlan, type Analysis, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { footageIssues } from './footage-issues.js';

function analysis(width: number, height: number): Analysis {
  return { media: { width, height, durationMs: 20_000 } } as unknown as Analysis;
}

function plan(over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

/** A camera move: [id, kind, startMs, endMs, scale?]. */
const move = ([id, kind, startMs, endMs, scale]: readonly [
  string,
  string,
  number,
  number,
  number?,
]) => ({ id, kind, range: { startMs, endMs }, ...(scale === undefined ? {} : { scale }) });

describe('footageIssues (FOOTAGE_UPSCALED)', () => {
  it('passes a full-HD vertical clip with the guide camera moves', () => {
    const camera = { moves: [move(['p', 'punch-in', 0, 2000]), move(['h', 'hit', 5000, 5400])] };
    expect(footageIssues(plan({ camera }), analysis(1080, 1920))).toEqual([]);
  });

  it('passes a 4K landscape clip on 9:16', () => {
    expect(footageIssues(plan(), analysis(3840, 2160))).toEqual([]);
  });

  it('warns when a small clip is blown up past 1.3x', () => {
    const [found] = footageIssues(plan(), analysis(720, 1280));
    expect(found?.code).toBe('FOOTAGE_UPSCALED');
    expect(found?.severity).toBe('warning');
    expect(found?.message).toContain('1.50×');
    expect(found?.path).toBe('canvases');
  });

  it('names landscape footage on a vertical canvas, and only that canvas', () => {
    const issues = footageIssues(plan({ canvases: ['9:16', '16:9'] }), analysis(1920, 1080));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('9:16');
    expect(issues[0]?.message).toContain('1.78×');
    expect(issues[0]?.hint).toContain('16:9');
  });

  it('multiplies an accent by the punch-in it sits in and names the moves', () => {
    const camera = {
      moves: [move(['p', 'punch-in', 0, 3000, 1.2]), move(['h', 'hit', 1000, 1400, 1.12])],
    };
    const [found] = footageIssues(plan({ camera }), analysis(1080, 1920));
    expect(found?.message).toContain('1.34×');
    expect(found?.message).toContain('"p" + "h"');
    expect(found?.path).toBe('camera.moves');
  });

  it('does not stack an accent on a punch-in it is outside of', () => {
    const camera = {
      moves: [move(['p', 'punch-in', 0, 900, 1.2]), move(['h', 'hit', 1000, 1400, 1.08])],
    };
    expect(footageIssues(plan({ camera }), analysis(1080, 1920))).toEqual([]);
  });
});
