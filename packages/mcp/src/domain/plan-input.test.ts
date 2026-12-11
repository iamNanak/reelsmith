import { describe, expect, it } from 'vitest';
import { canonicalJson, lineAndColumn, normalizePlanInput } from './plan-input.js';

const HOME = '/Users/me';

describe('normalizePlanInput', () => {
  it('passes an object through', () => {
    const result = normalizePlanInput({ version: 1 }, HOME);
    expect(result).toEqual({ ok: true, value: { version: 1 } });
  });

  it('parses a JSON string once', () => {
    const result = normalizePlanInput('{"version":1}', HOME);
    expect(result).toEqual({ ok: true, value: { version: 1 } });
  });

  it('does not parse twice: a JSON string inside a string stays a string', () => {
    const result = normalizePlanInput(JSON.stringify('{"version":1}'), HOME);
    expect(result).toEqual({ ok: true, value: '{"version":1}' });
  });

  it('reports PLAN_NOT_JSON with line, column and position', () => {
    const result = normalizePlanInput('{\n  "version": 1,\n}', HOME);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const [issue] = result.error;
      expect(issue?.code).toBe('PLAN_NOT_JSON');
      expect(issue?.message).toMatch(/line 3, column 1 \(character 18\)/);
      expect(issue?.hint).toContain('trailing comma');
    }
  });

  it('reports truncated JSON at the end', () => {
    const result = normalizePlanInput('{"version": 1', HOME);
    expect(result.ok ? '' : result.error[0]?.message).toMatch(/character 13/);
  });

  it('expands ~ and file:// in source.path', () => {
    const result = normalizePlanInput({ source: { kind: 'clip', path: '~/a b.mov' } }, HOME);
    expect(result).toEqual({
      ok: true,
      value: { source: { kind: 'clip', path: '/Users/me/a b.mov' } },
    });
  });

  it('turns a relative source.path into an issue at that path', () => {
    const result = normalizePlanInput({ source: { path: 'take1.mov' } }, HOME);
    expect(result.ok ? undefined : result.error[0]).toMatchObject({
      code: 'PATH_RELATIVE',
      path: 'source.path',
    });
  });
});

describe('normalizePlanInput broll paths', () => {
  const item = (path: string) => ({ id: 'pic', path, layout: 'full' });

  it('expands ~, file:// and quotes in broll[1].path the same way as source.path', () => {
    const plan = {
      broll: [
        item('/abs/a.jpg'),
        item('"~/Pictures/a b ü.jpg"'),
        item('file:///Users/me/x%20y.png'),
      ],
    };
    const result = normalizePlanInput(plan, HOME);
    expect(result.ok && (result.value as typeof plan).broll.map((b) => b.path)).toEqual([
      '/abs/a.jpg',
      '/Users/me/Pictures/a b ü.jpg',
      '/Users/me/x y.png',
    ]);
  });

  it('keeps a Windows picture path as an absolute path', () => {
    const result = normalizePlanInput({ broll: [item('C:\\Users\\me\\x.png')] }, HOME);
    expect(result.ok && (result.value as { broll: { path: string }[] }).broll[0]?.path).toBe(
      'C:\\Users\\me\\x.png',
    );
  });

  it('a bad path is an issue at broll[1].path; every bad path is reported', () => {
    const result = normalizePlanInput(
      { source: { path: 'take1.mov' }, broll: [item('/a.jpg'), item('pic.jpg'), item(' ')] },
      HOME,
    );
    expect(result.ok ? [] : result.error.map((i) => [i.code, i.path])).toEqual([
      ['PATH_RELATIVE', 'source.path'],
      ['PATH_RELATIVE', 'broll[1].path'],
      ['PATH_EMPTY', 'broll[2].path'],
    ]);
  });

  it("expands a sandwich or grid's extraPaths, reporting a bad one at its index", () => {
    const grid = { ...item('/a.jpg'), extraPaths: ['~/b.jpg', 'file:///Users/me/c.png'] };
    const result = normalizePlanInput({ broll: [grid] }, HOME);
    expect(
      result.ok && (result.value as { broll: { extraPaths: string[] }[] }).broll[0]?.extraPaths,
    ).toEqual(['/Users/me/b.jpg', '/Users/me/c.png']);
    const bad = normalizePlanInput({ broll: [{ ...grid, extraPaths: ['/b.jpg', 'c.png'] }] }, HOME);
    expect(bad.ok ? [] : bad.error.map((i) => [i.code, i.path])).toEqual([
      ['PATH_RELATIVE', 'broll[0].extraPaths[1]'],
    ]);
  });

  it('leaves a plan without broll, and non-string paths, untouched', () => {
    const plan = { version: 1, broll: [{ id: 'x', path: 3 }] };
    expect(normalizePlanInput(plan, HOME)).toEqual({ ok: true, value: plan });
  });
});

describe('lineAndColumn', () => {
  it('is 1-based', () => {
    expect(lineAndColumn('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
  });
});

describe('canonicalJson', () => {
  it('sorts keys at every level and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[{"y":2,"z":1}]},"b":1}',
    );
  });
});
