import { describe, expect, it } from 'vitest';
import {
  plainReelPath,
  planIdFromHash,
  reelFileName,
  sharePathFor,
  projectPathsFor,
  subtitlePathFor,
  shouldSendProgress,
  takenReelNames,
} from './naming.js';

describe('reelFileName', () => {
  it('keeps the stem and switches to .mp4', () => {
    expect(reelFileName('/x/My Take.final.mov')).toBe('My Take.final.mp4');
    expect(reelFileName('/x/टेक')).toBe('टेक.mp4');
    expect(reelFileName('/x/.hidden')).toBe('.hidden.mp4');
  });
});

describe('planIdFromHash', () => {
  it('uses 16 hex characters', () => {
    expect(planIdFromHash('0123456789abcdef0123')).toBe('pl-0123456789abcdef');
  });
});

describe('shouldSendProgress', () => {
  it('sends the first update, then at most once a second', () => {
    expect(shouldSendProgress(undefined, { atMs: 0, percent: 0 })).toBe(true);
    expect(shouldSendProgress({ atMs: 0, percent: 0 }, { atMs: 400, percent: 10 })).toBe(false);
    expect(shouldSendProgress({ atMs: 0, percent: 0 }, { atMs: 1000, percent: 10 })).toBe(true);
  });

  it('always sends 100 % once', () => {
    expect(shouldSendProgress({ atMs: 0, percent: 90 }, { atMs: 10, percent: 100 })).toBe(true);
    expect(shouldSendProgress({ atMs: 0, percent: 100 }, { atMs: 10, percent: 100 })).toBe(false);
  });

  it('skips repeats of the same percent', () => {
    expect(shouldSendProgress({ atMs: 0, percent: 5 }, { atMs: 5000, percent: 5 })).toBe(false);
  });
});

describe('sharePathFor', () => {
  it('adds " share" before .mp4, after any copy number or canvas', () => {
    expect(sharePathFor('/r/take1.mp4')).toBe('/r/take1 share.mp4');
    expect(sharePathFor('/r/take1 (2).mp4')).toBe('/r/take1 (2) share.mp4');
    expect(sharePathFor('C:\\r\\take1 16x9.mp4')).toBe('C:\\r\\take1 16x9 share.mp4');
  });
});

describe('takenReelNames', () => {
  it('counts a part file, and a share copy as taking its reel name too', () => {
    const taken = takenReelNames(['a.mp4.part', 'take1 share.mp4', 'b.mp4']);
    expect([...taken].sort()).toEqual(
      ['a.mp4', 'a.mp4.part', 'b.mp4', 'take1 share.mp4', 'take1.mp4'].sort(),
    );
  });

  it('reads a share part file the same way', () => {
    expect(takenReelNames(['take1 (2) share.mp4.part']).has('take1 (2).mp4')).toBe(true);
  });
});

describe('subtitlePathFor', () => {
  it('keeps the folder and stem, after any copy number or canvas', () => {
    expect(subtitlePathFor('/r/take1.mp4', 'srt')).toBe('/r/take1.srt');
    expect(subtitlePathFor('/r/take1 (2).mp4', 'srt')).toBe('/r/take1 (2).srt');
    expect(subtitlePathFor('C:\\r\\take1 16x9.mp4', 'vtt')).toBe('C:\\r\\take1 16x9.vtt');
  });

  it('puts the translation language before the extension, verbatim', () => {
    expect(subtitlePathFor('/r/take1.mp4', 'srt', 'en')).toBe('/r/take1.en.srt');
    expect(subtitlePathFor('/r/take1 (2).mp4', 'vtt', 'pt-BR')).toBe('/r/take1 (2).pt-BR.vtt');
  });
});

describe('takenReelNames with subtitle files', () => {
  it('S18: a subtitle file takes its reel name (plain, copy number, language)', () => {
    const taken = takenReelNames([
      'take1.srt',
      'a (2).vtt',
      'b.en.srt',
      'c.pt-BR.vtt',
      'd 16x9.srt',
      'e.hi-Latn.srt',
    ]);
    for (const reel of ['take1.mp4', 'a (2).mp4', 'b.mp4', 'c.mp4', 'd 16x9.mp4', 'e.mp4']) {
      expect(taken.has(reel)).toBe(true);
    }
  });

  it('keeps a dotted clip stem: "x.cut.srt" takes "x.cut.mp4" (and may take "x.mp4")', () => {
    const taken = takenReelNames(['x.cut.srt', 'take.raw.vtt', 'take1.en.srt', 'take1 (2).srt']);
    for (const reel of ['x.cut.mp4', 'take.raw.mp4', 'take1.mp4', 'take1 (2).mp4']) {
      expect(taken.has(reel)).toBe(true);
    }
  });

  it('does not read other files as subtitles', () => {
    const taken = takenReelNames(['notes.srt.txt', 'x.toolong.srt', 'y.mp4']);
    expect(taken.has('notes.mp4')).toBe(false);
    expect(taken.has('x.mp4')).toBe(false);
  });
});

describe('plainReelPath', () => {
  it('names the plain file a numbered reel sits beside', () => {
    expect(plainReelPath('/r/take1 (2).mp4', 'take1.mp4')).toBe('/r/take1.mp4');
    expect(plainReelPath('C:\\r\\take1 16x9 (3).mp4', 'take1 16x9.mp4')).toBe(
      'C:\\r\\take1 16x9.mp4',
    );
  });

  it('is undefined for a reel that has its plain name', () => {
    expect(plainReelPath('/r/take1.mp4', 'take1.mp4')).toBeUndefined();
  });
});

describe('projectPathsFor', () => {
  it('puts the project files beside the reel, after any copy number or canvas', () => {
    expect(projectPathsFor('/r/take1 (2).mp4')).toEqual({
      fcpxml: '/r/take1 (2).fcpxml',
      xmeml: '/r/take1 (2) premiere.xml',
      overlay: '/r/take1 (2) overlay.mov',
    });
  });

  it('a project file takes its reel name, so a new reel never lands beside old ones', () => {
    const taken = takenReelNames(['a.fcpxml', 'b 16x9 premiere.xml', 'c overlay.mov.part']);
    for (const reel of ['a.mp4', 'b 16x9.mp4', 'c.mp4']) expect(taken.has(reel)).toBe(true);
  });
});
