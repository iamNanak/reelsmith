import { inputMatrix, toBt709Steps, type ColourMatrix } from '@reelsmith/platform';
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
  return toBt709Steps(matrix, deep).map((step) => filter(step.name, step.args));
}

const HDR_STRATEGIES: Readonly<Record<HdrStrategy, () => ColourPlan>> = {
  'colour-approximate': () => ({ filters: toBt709('bt2020', true), warnings: ['HDR_APPROXIMATE'] }),
};
