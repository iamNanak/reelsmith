import type { PlanIssue } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { OpenFailedError, failureFromAnswer, failureFromError } from './open-failure.js';

const issue = (over: Partial<PlanIssue>): PlanIssue => ({
  severity: 'error',
  code: 'CUTS_OVERLAP',
  path: 'cuts[1]',
  message: 'Cuts 0 and 1 overlap.',
  ...over,
});

const STYLE_ERROR = issue({
  code: 'CAPTIONS_INVALID',
  path: 'style.id',
  message: 'Style "mural": captions.json presets.word-cut.highlight.curve is not a known field.',
  hint: 'Known fields: kind, scale, ms, spacing.',
});

describe('failureFromAnswer', () => {
  it('says a caption style problem in plain words and keeps the engine text as details', () => {
    const failure = failureFromAnswer({ issues: [STYLE_ERROR] }, 'fallback');
    expect(failure.title).toBe("Couldn't open this clip");
    expect(failure.reason).toBe(
      `The "mural" caption style has a setting this build can't read. Rebuild Reelsmith, restart the Studio and try again.`,
    );
    expect(failure.details).toEqual([
      'CAPTIONS_INVALID at style.id: Style "mural": captions.json presets.word-cut.highlight.curve is not a known field. Known fields: kind, scale, ms, spacing.',
    ]);
  });

  it('leaves warnings out', () => {
    const warning = issue({ severity: 'warning', code: 'MUSIC_MISSING', message: 'No music.' });
    const failure = failureFromAnswer({ issues: [warning, issue({})] }, 'fallback');
    expect(failure.reason).toBe('Cuts 0 and 1 overlap.');
    expect(failure.details).toEqual(['CUTS_OVERLAP at cuts[1]: Cuts 0 and 1 overlap.']);
  });

  it('falls back to the given text when no error is listed', () => {
    expect(failureFromAnswer({ text: 'long dump' }, 'The plan was refused.')).toEqual({
      title: "Couldn't open this clip",
      reason: 'The plan was refused.',
      details: [],
    });
  });
});

describe('failureFromError', () => {
  it('unwraps an OpenFailedError', () => {
    const failure = failureFromAnswer({ issues: [issue({})] }, 'x');
    expect(failureFromError(new OpenFailedError(failure))).toBe(failure);
  });

  it('uses an ordinary error message as the reason', () => {
    expect(failureFromError(new Error('No such file')).reason).toBe('No such file');
    expect(failureFromError('').reason).toBe('Something stopped the open.');
  });
});
