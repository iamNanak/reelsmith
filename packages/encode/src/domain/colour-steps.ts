import { filter, type Filter } from './filter-graph.js';

/** Colour facts of the source video stream, from ffprobe. */
export interface SourceColour {
  /** ffprobe `color_space`, e.g. bt709, smpte170m, bt470bg, bt2020nc, unknown. */
  readonly matrix: string | undefined;
  readonly transfer: 'sdr' | 'hlg' | 'pq';
  readonly bitDepth: number;
  /** Coded height, used to guess the matrix of untagged clips. */
  readonly height: number;
}

/**
 * How HDR (HLG/PQ) sources become SDR BT.709. This ffmpeg build has no zscale/libplacebo,
 * so real tone mapping waits on spike D5.
 * TODO(D5): add 'scale-vt' (VideoToolbox), 'vision-helper' (AVAssetReader) or 'zimg' once
 * the spike picks one; 'colour-approximate' only converts primaries/matrix, no tone mapping.
 */
export type HdrStrategy = 'colour-approximate';

export type ColourWarning = 'HDR_APPROXIMATE';

export interface ColourPlan {
  readonly filters: readonly Filter[];
  readonly warnings: readonly ColourWarning[];
}

/** Names understood by the colorspace filter's `iall` option. */
export type ColourMatrix = 'bt709' | 'bt601-6-525' | 'bt601-6-625' | 'bt2020';

const KNOWN_MATRICES: Readonly<Record<string, ColourMatrix>> = {
  bt709: 'bt709',
  smpte170m: 'bt601-6-525',
  bt470bg: 'bt601-6-625',
  bt2020nc: 'bt2020',
  bt2020c: 'bt2020',
};

/** Below this height an untagged clip is treated as SD (BT.601), as ffmpeg does. */
const HD_MIN_HEIGHT = 720;

export function inputMatrix(colour: SourceColour): ColourMatrix {
  const known = colour.matrix === undefined ? undefined : KNOWN_MATRICES[colour.matrix];
  if (known !== undefined) return known;
  return colour.height < HD_MIN_HEIGHT ? 'bt601-6-525' : 'bt709';
}

/**
 * Filters that bring any source to 8-bit BT.709 SDR. The fast path (8-bit BT.709 SDR)
 * adds nothing. Deeper sources are dithered (Floyd–Steinberg) so gradients do not band.
 */
export function colourSteps(
  colour: SourceColour,
  options: { readonly hdr?: HdrStrategy } = {},
): ColourPlan {
  if (colour.transfer !== 'sdr') {
    return HDR_STRATEGIES[options.hdr ?? 'colour-approximate']();
  }
  const matrix = inputMatrix(colour);
  const deep = colour.bitDepth > 8;
  if (matrix === 'bt709' && !deep) return { filters: [], warnings: [] };
  return { filters: toBt709(matrix, deep), warnings: [] };
}

function toBt709(matrix: ColourMatrix, deep: boolean): Filter[] {
  const convert: Record<string, string> = { all: 'bt709', iall: matrix, format: 'yuv420p' };
  if (deep) convert.dither = 'fsb';
  return [filter('format', [deep ? 'yuv420p10le' : 'yuv420p']), filter('colorspace', convert)];
}

const HDR_STRATEGIES: Readonly<Record<HdrStrategy, () => ColourPlan>> = {
  'colour-approximate': () => ({ filters: toBt709('bt2020', true), warnings: ['HDR_APPROXIMATE'] }),
};
