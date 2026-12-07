import { describe, expect, it } from 'vitest';
import { planInput } from '../../test/fixtures.js';
import type { PlanIssue } from './issues.js';
import { parseEditPlan } from './parse-edit-plan.js';

function issuesFor(input: unknown): PlanIssue[] {
  const result = parseEditPlan(input);
  if (result.ok) {
    throw new Error('expected the plan to be rejected');
  }
  return result.error;
}

function codesAt(input: unknown, path: string): string[] {
  return issuesFor(input)
    .filter((issue) => issue.path === path)
    .map((issue) => issue.code);
}

const music = { id: 'music', trackId: 'lofi-01' };

describe('parseEditPlan', () => {
  it('accepts the fixture plan and fills defaults', () => {
    const result = parseEditPlan(planInput);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.captions).toEqual({
        enabled: true,
        emphasis: [],
        overrides: [],
        replace: [],
      });
      expect(result.value.audio.music).toBeUndefined();
    }
  });

  it('flags a top-level typo with a did-you-mean hint', () => {
    const issue = issuesFor({ ...planInput, caption: {} }).find((i) => i.code === 'UNKNOWN_KEY');

    expect(issue).toMatchObject({ path: 'caption', hint: 'Did you mean "captions"?' });
  });

  it('flags a nested typo at its full path', () => {
    const cuts = [{ id: 'c1', rnage: { startMs: 1, endMs: 2 }, reason: 'manual' }];
    const issue = issuesFor({ ...planInput, cuts }).find((i) => i.code === 'UNKNOWN_KEY');

    expect(issue).toMatchObject({
      path: 'cuts[0].rnage',
      hint: 'Did you mean "range"? It is required and missing.',
    });
  });

  it('reports a missing style as MISSING_KEY', () => {
    const withoutStyle: Record<string, unknown> = { ...planInput };
    delete withoutStyle.style;

    expect(codesAt(withoutStyle, 'style')).toEqual(['MISSING_KEY']);
  });

  it('pairs a "stlye" typo with the missing style', () => {
    const { style, ...withoutStyle } = planInput;
    const issues = issuesFor({ ...withoutStyle, stlye: style });

    expect(issues.find((i) => i.code === 'UNKNOWN_KEY')).toMatchObject({
      path: 'stlye',
      hint: 'Did you mean "style"? It is required and missing.',
    });
  });

  it('reports a missing nested key at its full path', () => {
    const cuts = [{ id: 'c1', range: { startMs: 1, endMs: 2 } }];
    const issue = issuesFor({ ...planInput, cuts }).find((i) => i.path === 'cuts[0].reason');

    expect(issue).toMatchObject({ code: 'MISSING_KEY', message: 'Missing required key "reason"' });
  });

  it('rejects a range whose end is not after its start', () => {
    const cuts = [{ id: 'c1', range: { startMs: 500, endMs: 500 }, reason: 'manual' }];

    expect(codesAt({ ...planInput, cuts }, 'cuts[0].range')).toEqual(['CUSTOM']);
  });

  it('rejects an unknown canvas', () => {
    expect(codesAt({ ...planInput, canvases: ['2:1'] }, 'canvases[0]')).toEqual(['INVALID_VALUE']);
  });

  it('rejects music ducking outside 10–14 dB', () => {
    const audio = { music: { ...music, duckDb: 30 } };

    expect(codesAt({ ...planInput, audio }, 'audio.music.duckDb')).toEqual(['TOO_BIG']);
  });

  it('rejects an unsupported version with an upgrade hint', () => {
    const issues = issuesFor({ ...planInput, version: 2 });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'UNSUPPORTED_VERSION', path: 'version' });
    expect(issues[0]?.hint).toMatch(/version 1/);
  });

  it('rejects a relative source path', () => {
    const source = { ...planInput.source, path: 'take1.mov' };

    expect(codesAt({ ...planInput, source }, 'source.path')).toEqual(['CUSTOM']);
  });

  it('rejects blank override text', () => {
    const captions = { overrides: [{ word: 1, text: '   ' }] };

    expect(codesAt({ ...planInput, captions }, 'captions.overrides[0].text')).toEqual([
      'TOO_SMALL',
    ]);
  });

  it('normalises override text to NFC', () => {
    const captions = { overrides: [{ word: 1, text: 'café' }] };
    const result = parseEditPlan({ ...planInput, captions });

    expect(result.ok && result.value.captions.overrides[0]?.text).toBe('café');
  });

  it('fills an empty dictionary on old captions without replace', () => {
    const captions = { enabled: true, emphasis: [1], overrides: [] };
    const result = parseEditPlan({ ...planInput, captions });

    expect(result.ok && result.value.captions.replace).toEqual([]);
  });

  it('trims a dictionary rule and accepts six words', () => {
    const replace = [{ from: '  one two three four five six ', to: ' 1–6 ' }];
    const result = parseEditPlan({ ...planInput, captions: { replace } });

    expect(result.ok && result.value.captions.replace).toEqual([
      { from: 'one two three four five six', to: '1–6' },
    ]);
  });

  it('rejects a blank, too long or seven-word dictionary from, and a blank to', () => {
    const at = (rule: unknown, path: string) =>
      codesAt({ ...planInput, captions: { replace: [rule] } }, `captions.replace[0].${path}`);

    expect(at({ from: '  ', to: 'x' }, 'from')).toEqual(['TOO_SMALL']);
    expect(at({ from: 'a'.repeat(61), to: 'x' }, 'from')).toEqual(['TOO_BIG']);
    expect(at({ from: 'a b c d e f g', to: 'x' }, 'from')).toEqual(['CUSTOM']);
    expect(at({ from: 'a', to: ' ' }, 'to')).toEqual(['TOO_SMALL']);
  });

  it('caps the dictionary at 50 rules', () => {
    const replace = Array.from({ length: 51 }, (_, i) => ({ from: `w${String(i)}`, to: 'x' }));

    expect(codesAt({ ...planInput, captions: { replace } }, 'captions.replace')).toEqual([
      'TOO_BIG',
    ]);
  });

  it('rejects an id with spaces or capitals', () => {
    const cuts = [{ id: 'Cut 1', range: { startMs: 1, endMs: 2 }, reason: 'manual' }];

    expect(codesAt({ ...planInput, cuts }, 'cuts[0].id')).toEqual(['INVALID_FORMAT']);
  });

  it('runs the shape rules after a clean parse', () => {
    const cuts = [
      { id: 'a', range: { startMs: 100, endMs: 300 }, reason: 'manual' },
      { id: 'b', range: { startMs: 200, endMs: 400 }, reason: 'manual' },
    ];

    expect(codesAt({ ...planInput, cuts }, 'cuts[1].range.startMs')).toEqual(['CUTS_OVERLAP']);
  });

  it('allows touching cuts', () => {
    const cuts = [
      { id: 'a', range: { startMs: 100, endMs: 200 }, reason: 'manual' },
      { id: 'b', range: { startMs: 200, endMs: 400 }, reason: 'manual' },
    ];

    expect(parseEditPlan({ ...planInput, cuts }).ok).toBe(true);
  });

  it('rejects an id shared by a cut and the music', () => {
    const audio = { music: { ...music, id: 'cut-gap' } };

    expect(codesAt({ ...planInput, audio }, 'audio.music.id')).toEqual(['DUPLICATE_ID']);
  });

  it.each([[null], ['a plan'], [42], [[]]])('returns issues for non-object input %j', (input) => {
    expect(() => parseEditPlan(input)).not.toThrow();
    expect(issuesFor(input).length).toBeGreaterThan(0);
  });
});
