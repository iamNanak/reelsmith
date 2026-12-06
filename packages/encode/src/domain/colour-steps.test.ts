import { describe, expect, it } from 'vitest';
import { colourSteps, inputMatrix, type SourceColour } from './colour-steps.js';
import { FilterGraphBuilder } from './filter-graph.js';

function render(colour: SourceColour, hdr?: 'colour-approximate'): string {
  const plan = colourSteps(colour, hdr === undefined ? {} : { hdr });
  if (plan.filters.length === 0) return '';
  return new FilterGraphBuilder().chain({ inputs: ['in'], filters: plan.filters }).build();
}

const sdr709: SourceColour = { matrix: 'bt709', transfer: 'sdr', bitDepth: 8, height: 1080 };

describe('inputMatrix', () => {
  it('maps ffprobe colour spaces to colorspace filter names', () => {
    expect(inputMatrix({ ...sdr709, matrix: 'smpte170m' })).toBe('bt601-6-525');
    expect(inputMatrix({ ...sdr709, matrix: 'bt470bg' })).toBe('bt601-6-625');
    expect(inputMatrix({ ...sdr709, matrix: 'bt2020nc' })).toBe('bt2020');
    expect(inputMatrix(sdr709)).toBe('bt709');
  });

  it('guesses like ffmpeg when untagged: SD is BT.601, HD is BT.709', () => {
    expect(inputMatrix({ ...sdr709, matrix: 'unknown', height: 360 })).toBe('bt601-6-525');
    expect(inputMatrix({ ...sdr709, height: 1080, matrix: undefined })).toBe('bt709');
  });
});

describe('colourSteps', () => {
  it('does nothing for 8-bit BT.709 SDR', () => {
    expect(colourSteps(sdr709)).toEqual({ filters: [], warnings: [] });
  });

  it('converts BT.601 to BT.709', () => {
    expect(render({ ...sdr709, matrix: 'smpte170m', height: 720 })).toBe(
      '[in]format=yuv420p,colorspace=all=bt709:iall=bt601-6-525:format=yuv420p',
    );
  });

  it('dithers 10-bit BT.709 down to 8-bit', () => {
    expect(render({ ...sdr709, bitDepth: 10 })).toBe(
      '[in]format=yuv420p10le,colorspace=all=bt709:iall=bt709:format=yuv420p:dither=fsb',
    );
  });

  it('approximates HDR with a BT.2020 → BT.709 conversion and warns', () => {
    const plan = colourSteps({ ...sdr709, matrix: 'bt2020nc', transfer: 'hlg', bitDepth: 10 });
    expect(plan.warnings).toEqual(['HDR_APPROXIMATE']);
    expect(render({ ...sdr709, matrix: 'bt2020nc', transfer: 'pq', bitDepth: 10 })).toBe(
      '[in]format=yuv420p10le,colorspace=all=bt709:iall=bt2020:format=yuv420p:dither=fsb',
    );
  });

  it('defaults to the colour-approximate HDR strategy', () => {
    const hdr: SourceColour = { ...sdr709, transfer: 'hlg', bitDepth: 10 };
    expect(colourSteps(hdr)).toEqual(colourSteps(hdr, { hdr: 'colour-approximate' }));
  });
});
