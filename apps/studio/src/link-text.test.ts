import { describe, expect, it } from 'vitest';
import { jobView } from './api.js';
import { downloadLabel, stageWord } from './link-text.js';

const job = (stage: string, percent: number) =>
  jobView({ jobId: 'dj-1', state: 'running', stage, percent });

describe('downloadLabel', () => {
  it('shows the percent while downloading', () => {
    expect(downloadLabel(job('downloading', 42))).toBe('Downloading · 42%');
  });

  it('adds the sizes when the total is known', () => {
    expect(downloadLabel(job('downloading', 42), 500_000_000)).toBe(
      'Downloading · 42% (210 MB of 500 MB)',
    );
  });

  it('says plain Downloading before any progress', () => {
    expect(downloadLabel(job('checking', 0))).toBe('Downloading');
    expect(downloadLabel(job('downloading', 0))).toBe('Downloading');
  });

  it('names the merging and saving stages', () => {
    expect(downloadLabel(job('merging', 90))).toBe('Merging');
    expect(downloadLabel(job('saving', 97))).toBe('Saving');
  });
});

describe('stageWord', () => {
  it('maps engine stages to one word for the progress bar', () => {
    expect(stageWord('checking')).toBe('Downloading');
    expect(stageWord('downloading')).toBe('Downloading');
    expect(stageWord('merging')).toBe('Merging');
    expect(stageWord('saving')).toBe('Saving');
  });
});

describe('downloadLabel on the stored progress', () => {
  it('reads the one-word stages startLink keeps in analyzeJob', () => {
    expect(downloadLabel(job('Downloading', 42))).toBe('Downloading · 42%');
    expect(downloadLabel(job('Merging', 90))).toBe('Merging');
    expect(downloadLabel(job('Saving', 97))).toBe('Saving');
  });
});
