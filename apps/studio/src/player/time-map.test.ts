import type { TimelineSegment } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { outputToSource, sourceToOutput } from './time-map.js';

// Draft playback keeps output time, so these pin how the two clocks map across a cut.
const segments: TimelineSegment[] = [
  { sourceStartMs: 0, sourceEndMs: 2000, outputStartMs: 0 },
  { sourceStartMs: 3000, sourceEndMs: 5000, outputStartMs: 2000 },
];

describe('time map across a cut', () => {
  it('maps output time to source time', () => {
    expect(outputToSource(segments, 2500)).toBe(3500);
  });

  it('a source time inside the cut maps to where the output resumes', () => {
    expect(sourceToOutput(segments, 2500)).toBe(2000);
  });

  it('a source time after the cut maps past it', () => {
    expect(sourceToOutput(segments, 4000)).toBe(3000);
  });
});
