import { describe, expect, it } from 'vitest';
import { inputMatrix, stillColour, toBt709Steps, type StreamColour } from './still-colour.js';

const HDR_STEPS = [
  { name: 'format', args: ['yuv420p10le'] },
  {
    name: 'colorspace',
    args: { all: 'bt709', iall: 'bt2020', format: 'yuv420p', dither: 'fsb' },
  },
];

const scale = (in_color_matrix: string, in_range: string) => ({
  in_color_matrix,
  in_range,
  out_range: 'full',
  out_color_matrix: 'bt601',
});

describe('inputMatrix', () => {
  const hd = { matrix: 'bt709', height: 1080 };

  it('maps ffprobe colour spaces to colorspace filter names', () => {
    expect(inputMatrix({ ...hd, matrix: 'smpte170m' })).toBe('bt601-6-525');
    expect(inputMatrix({ ...hd, matrix: 'bt470bg' })).toBe('bt601-6-625');
    expect(inputMatrix({ ...hd, matrix: 'bt2020nc' })).toBe('bt2020');
    expect(inputMatrix(hd)).toBe('bt709');
  });

  it('guesses when untagged: SD is BT.601, HD is BT.709', () => {
    expect(inputMatrix({ matrix: 'unknown', height: 360 })).toBe('bt601-6-525');
    expect(inputMatrix({ matrix: undefined, height: 719 })).toBe('bt601-6-525');
    expect(inputMatrix({ matrix: undefined, height: 720 })).toBe('bt709');
  });
});

describe('toBt709Steps', () => {
  it('converts 8-bit sources without dither', () => {
    expect(toBt709Steps('bt601-6-525', false)).toEqual([
      { name: 'format', args: ['yuv420p'] },
      { name: 'colorspace', args: { all: 'bt709', iall: 'bt601-6-525', format: 'yuv420p' } },
    ]);
  });

  it('dithers deeper sources', () => {
    expect(toBt709Steps('bt2020', true)).toEqual(HDR_STEPS);
  });
});

describe('stillColour', () => {
  const tagged709: StreamColour = { colorSpace: 'bt709', colorRange: 'tv', height: 1920 };

  it('reads a tagged BT.709 limited-range stream (our reels) as tagged', () => {
    expect(stillColour(tagged709)).toEqual({ steps: [], scale: scale('bt709', 'tv') });
  });

  it('reads a tagged BT.601 stream with the BT.601 matrix', () => {
    const sd = { colorSpace: 'smpte170m', colorRange: 'tv', height: 360 };
    expect(stillColour(sd).scale).toEqual(scale('smpte170m', 'tv'));
    expect(stillColour({ ...sd, colorSpace: 'bt470bg' }).scale).toEqual(scale('bt470bg', 'tv'));
  });

  it('guesses an untagged matrix from the height and an untagged range as limited', () => {
    expect(stillColour({ height: 360 })).toEqual({ steps: [], scale: scale('smpte170m', 'tv') });
    expect(stillColour({ colorSpace: 'unknown', colorRange: 'unknown', height: 1080 })).toEqual({
      steps: [],
      scale: scale('bt709', 'tv'),
    });
  });

  it('reads a full-range (pc) stream as full range', () => {
    expect(stillColour({ ...tagged709, colorRange: 'pc' }).scale).toEqual(scale('bt709', 'pc'));
  });

  it.each([
    ['HLG', { colorTransfer: 'arib-std-b67' }],
    ['PQ', { colorTransfer: 'smpte2084' }],
    ['a BT.2020 matrix', { colorSpace: 'bt2020nc' }],
  ])('takes %s through the reel’s HDR approximation, then reads it as BT.709', (_, tags) => {
    const hdr = stillColour({ ...tagged709, ...tags });
    expect(hdr).toEqual({ steps: HDR_STEPS, scale: scale('bt709', 'tv') });
  });

  it('keeps a full-range HDR stream full range after the conversion', () => {
    const hdr = { colorSpace: 'bt2020nc', colorRange: 'pc', height: 2160 };
    expect(stillColour(hdr).scale).toEqual(scale('bt709', 'pc'));
  });
});
