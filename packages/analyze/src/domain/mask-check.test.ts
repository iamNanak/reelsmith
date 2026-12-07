import { describe, expect, it } from 'vitest';
import { checkMask, helperFramesDone, parseMaskFacts } from './mask-check.js';

const size = { width: 540, height: 960 };

describe('parseMaskFacts', () => {
  it('reads size and the counted frames', () => {
    const json = { streams: [{ width: 540, height: 960, nb_read_frames: '901' }] };
    expect(parseMaskFacts(json)).toEqual({ width: 540, height: 960, frames: 901 });
  });

  it.each([null, {}, { streams: [] }, { streams: [{ width: 540, height: 960 }] }])(
    'gives undefined for %j',
    (json) => {
      expect(parseMaskFacts(json)).toBeUndefined();
    },
  );
});

describe('checkMask', () => {
  it.each([899, 900, 901])('accepts %i frames for 900 expected', (frames) => {
    expect(checkMask({ facts: { ...size, frames }, expectedFrames: 900, size }).ok).toBe(true);
  });

  it.each([898, 902, 0])('rejects %i frames for 900 expected', (frames) => {
    const result = checkMask({ facts: { ...size, frames }, expectedFrames: 900, size });
    expect(!result.ok && result.error.code).toBe('MASK_FAILED');
  });

  it('rejects a mask of the wrong size or one that could not be read', () => {
    const wrong = checkMask({
      facts: { width: 960, height: 540, frames: 900 },
      expectedFrames: 900,
      size,
    });
    expect(!wrong.ok && wrong.error.message).toContain('960x540');
    expect(checkMask({ facts: undefined, expectedFrames: 900, size }).ok).toBe(false);
  });
});

describe('helperFramesDone', () => {
  it('reads the frame count from the final progress event', () => {
    expect(helperFramesDone('{"done":true,"event":"progress","fps":41.2,"frames":1719}')).toBe(
      1719,
    );
  });

  it.each([
    '{"done":false,"event":"progress","frames":40}',
    '{"event":"start","inSize":"4x4"}',
    '{"event":"progress","done":true}',
    'not json',
  ])('ignores %s', (line) => {
    expect(helperFramesDone(line)).toBeUndefined();
  });
});
