import { describe, expect, it } from 'vitest';
import { blankMessage, dataProblem, lutChoices, renderReady, scrollAfter } from './form-rules.js';

describe('blankMessage (empty submits)', () => {
  it('an empty or blank field gives the message', () => {
    expect(blankMessage('', 'Type a clip path first.')).toBe('Type a clip path first.');
    expect(blankMessage('  \n ', 'Paste a link first.')).toBe('Paste a link first.');
  });

  it('a filled field gives nothing', () => {
    expect(blankMessage(' /clip.mov ', 'Type a clip path first.')).toBeUndefined();
  });
});

describe('renderReady (Export subtitles, Grab stills)', () => {
  const done = { status: 'done', jobId: 'j1', planId: 'p1' } as const;

  it('ready once a render of this plan is done', () => {
    expect(renderReady(done, 'p1')).toBe(true);
  });

  it('not ready before a render, while one runs, or after it failed', () => {
    expect(renderReady({ status: 'idle' }, 'p1')).toBe(false);
    expect(renderReady({ ...done, status: 'running' }, 'p1')).toBe(false);
    expect(renderReady({ ...done, status: 'failed' }, 'p1')).toBe(false);
  });

  it('not ready when the shown render is of another edit, or has no job', () => {
    expect(renderReady(done, 'p2')).toBe(false);
    expect(renderReady({ status: 'done', planId: 'p1' }, 'p1')).toBe(false);
    expect(renderReady(done, undefined)).toBe(false);
  });
});

describe('dataProblem (visual data)', () => {
  it('a JSON object is fine', () => {
    expect(dataProblem('{"value": 42}')).toBeUndefined();
    expect(dataProblem(' {} ')).toBeUndefined();
  });

  it('bad JSON says so, with the parser reason when it is short', () => {
    const problem = dataProblem('{"value": 42,}');
    expect(problem).toMatch(/^Data is not valid JSON: .+\.$/);
    expect(problem).toContain('position 13');
  });

  it('empty data is not valid JSON either', () => {
    expect(dataProblem('   ')).toMatch(/^Data is not valid JSON/);
  });

  it('a long parser reason is left out', () => {
    expect(dataProblem(`"${'x'.repeat(30)}`, 20)).toBe('Data is not valid JSON.');
  });

  it('JSON that is not an object (a list, a number, null) asks for an object', () => {
    for (const text of ['[1, 2]', '42', 'null', '"text"']) {
      expect(dataProblem(text)).toBe('Data must be a JSON object, like {"value": 42}.');
    }
  });
});

describe('scrollAfter (inspector redraw)', () => {
  it('the same tab keeps its scroll position', () => {
    expect(scrollAfter({ from: 'audio', to: 'audio', scrollTop: 420 })).toBe(420);
  });

  it('a new tab starts at the top', () => {
    expect(scrollAfter({ from: 'audio', to: 'look', scrollTop: 420 })).toBe(0);
    expect(scrollAfter({ from: undefined, to: 'look', scrollTop: 420 })).toBe(0);
  });
});

describe('lutChoices (Look)', () => {
  it('lists neutral once, first, even when the catalogue has its own', () => {
    const { base } = lutChoices([
      { id: 'neutral', title: 'Neutral' },
      { id: 'warm', title: 'Warm film' },
    ]);
    expect(base.map((o) => o.value)).toEqual(['neutral', 'warm']);
    expect(base[0]?.label).toBe('neutral (no look)');
    expect(base[1]?.label).toBe('warm — Warm film');
  });

  it('a LUT without a title shows its id', () => {
    expect(lutChoices([{ id: 'teal', title: '' }]).base[1]?.label).toBe('teal');
  });

  it('span looks have no neutral; their default is the first real LUT', () => {
    const choices = lutChoices([
      { id: 'neutral', title: '' },
      { id: 'warm', title: '' },
      { id: 'cool', title: '' },
    ]);
    expect(choices.span.map((o) => o.value)).toEqual(['warm', 'cool']);
    expect(choices.spanDefault).toBe('warm');
  });

  it('no LUTs: only neutral for the base, nothing for spans', () => {
    const choices = lutChoices([]);
    expect(choices.base.map((o) => o.value)).toEqual(['neutral']);
    expect(choices.span).toEqual([]);
    expect(choices.spanDefault).toBeUndefined();
  });
});
