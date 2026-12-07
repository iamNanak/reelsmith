import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan } from '../../test/fixtures.js';
import { CameraMoveSchema } from './camera.js';
import { checkPlanAgainstAnalysis } from './check-plan-against-analysis.js';
import { checkPlanShape } from './plan-shape-rules.js';

type Kind = 'punch-in' | 'zoom' | 'punch' | 'hit';

/** [startMs, endMs] or [startMs, endMs, scale]. */
type Span = readonly [number, number, number?];

function move(id: string, kind: Kind, [startMs, endMs, scale]: Span) {
  return { id, kind, range: { startMs, endMs }, ...(scale === undefined ? {} : { scale }) };
}

function shapeCodes(moves: ReturnType<typeof move>[]) {
  return checkPlanShape(parsedPlan({ camera: { moves } })).map((issue) => issue.code);
}

function analysisIssues(moves: ReturnType<typeof move>[]) {
  return checkPlanAgainstAnalysis(parsedPlan({ camera: { moves } }), parsedAnalysis());
}

describe('camera accent defaults', () => {
  it('gives punch 1.04 and hit 1.06, and leaves punch-in and zoom at 1.15', () => {
    const scale = (kind: Kind) =>
      CameraMoveSchema.parse({ id: 'a', kind, range: { startMs: 0, endMs: 400 } }).scale;
    expect(scale('punch')).toBe(1.04);
    expect(scale('hit')).toBe(1.06);
    expect(scale('punch-in')).toBe(1.15);
    expect(scale('zoom')).toBe(1.15);
    expect(CameraMoveSchema.parse({ id: 'a', range: { startMs: 0, endMs: 400 } })).toMatchObject({
      kind: 'punch-in',
      scale: 1.15,
    });
  });

  it('keeps a scale the plan gives', () => {
    const parsed = CameraMoveSchema.parse(move('a', 'hit', [0, 400, 1.1]));
    expect(parsed.scale).toBe(1.1);
  });
});

describe('camera accent shape rules', () => {
  it('lets an accent run inside a punch-in or a zoom', () => {
    expect(
      shapeCodes([move('base', 'punch-in', [0, 1200]), move('p', 'punch', [400, 900])]),
    ).toEqual([]);
    expect(shapeCodes([move('z', 'zoom', [0, 1200]), move('h', 'hit', [300, 800])])).toEqual([]);
  });

  it('still forbids two base moves overlapping', () => {
    const codes = shapeCodes([
      move('a', 'punch-in', [0, 1000]),
      move('p', 'punch', [200, 600]),
      move('b', 'zoom', [900, 1500]),
    ]);
    expect(codes).toEqual(['CAMERA_OVERLAP']);
  });

  it('forbids accents overlapping, counting the punch lead-in of 120 ms', () => {
    expect(shapeCodes([move('h', 'hit', [0, 400]), move('p', 'punch', [500, 900])])).toEqual([
      'CAMERA_OVERLAP',
    ]);
    expect(shapeCodes([move('h', 'hit', [0, 400]), move('p', 'punch', [520, 900])])).toEqual([]);
    expect(shapeCodes([move('p', 'punch', [0, 400]), move('h', 'hit', [300, 700])])).toEqual([
      'CAMERA_OVERLAP',
    ]);
  });

  it('wants every move sorted by start', () => {
    const codes = shapeCodes([move('a', 'punch-in', [0, 2000]), move('p', 'punch', [1500, 1900])]);
    expect(codes).toEqual([]);
    const unsorted = shapeCodes([
      move('p', 'punch', [1500, 1900]),
      move('a', 'punch-in', [0, 2000]),
    ]);
    expect(unsorted).toEqual(['CAMERA_NOT_SORTED']);
  });

  it('checks an accent length of 200 to 1500 ms', () => {
    expect(shapeCodes([move('p', 'punch', [0, 150])])).toEqual(['CAMERA_ACCENT_RANGE']);
    expect(shapeCodes([move('p', 'punch', [0, 2000])])).toEqual(['CAMERA_ACCENT_RANGE']);
    expect(shapeCodes([move('p', 'punch', [0, 200]), move('h', 'hit', [1000, 2500])])).toEqual([]);
  });

  it('checks the accent scale per kind', () => {
    expect(shapeCodes([move('p', 'punch', [0, 400, 1.15])])).toEqual(['CAMERA_SCALE_RANGE']);
    expect(shapeCodes([move('p', 'punch', [0, 400, 1.01])])).toEqual(['CAMERA_SCALE_RANGE']);
    expect(shapeCodes([move('h', 'hit', [0, 400, 1.12])])).toEqual([]);
    expect(shapeCodes([move('h', 'hit', [0, 400, 1.13])])).toEqual(['CAMERA_SCALE_RANGE']);
    expect(shapeCodes([move('i', 'punch-in', [0, 400, 1.5])])).toEqual([]);
  });

  it('names the right path and hint', () => {
    const [issue] = checkPlanShape(
      parsedPlan({ camera: { moves: [move('p', 'punch', [0, 400, 1.2])] } }),
    );
    expect(issue).toMatchObject({ path: 'camera.moves[0].scale', severity: 'error' });
    expect(issue?.hint).toContain('1.02');
    expect(issue?.hint).toContain('1.08');
  });
});

describe('camera accent analysis checks', () => {
  it('warns when the accent moment is inside a cut', () => {
    // The fixture plan cuts 1250–1550 and 2950–4850.
    const issues = analysisIssues([move('p', 'punch', [3000, 3400])]);
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'CAMERA_ACCENT_CUT',
        severity: 'warning',
        path: 'camera.moves[0].range.startMs',
      }),
    ]);
  });

  it('does not warn when only the accent tail runs into a cut', () => {
    expect(analysisIssues([move('h', 'hit', [2700, 3100])])).toEqual([]);
  });

  it('warns about accents closer than 1 s in the output, counting removed footage', () => {
    // 2600 and 5000 are 2.4 s apart in the source but 0.5 s apart once 2950–4850 is cut.
    const issues = analysisIssues([move('a', 'hit', [2600, 2900]), move('b', 'hit', [5000, 5300])]);
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'CAMERA_ACCENTS_CLOSE',
        path: 'camera.moves[1].range.startMs',
      }),
    ]);
    expect(analysisIssues([move('a', 'hit', [0, 300]), move('b', 'hit', [1000, 1300])])).toEqual(
      [],
    );
  });

  it('warns once when a reel has more than three accents', () => {
    // Output times 0, 1100, 2200 and 3300 ms once the cuts are gone: none closer than 1 s.
    const moves = [0, 1100, 2500, 5500].map((at, i) =>
      move(`h${String(i)}`, 'hit', [at, at + 300]),
    );
    const codes = analysisIssues(moves).map((issue) => issue.code);
    expect(codes).toEqual(['CAMERA_ACCENTS_MANY']);
  });

  it('reports an accent past the clip end like any move', () => {
    const codes = analysisIssues([move('h', 'hit', [7900, 8200])]).map((issue) => issue.code);
    expect(codes).toEqual(['OUT_OF_RANGE']);
  });
});
