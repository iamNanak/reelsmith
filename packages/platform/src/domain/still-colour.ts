/**
 * Colour rules shared by encode (reels, the `look` stills) and analyze (clip stills): how to
 * read a video stream's YUV, from its ffprobe tags. Pure: tag names in, ffmpeg option values
 * out; each package builds its own filter text from these.
 */

/** Names understood by the colorspace filter's `iall` option. */
export type ColourMatrix = 'bt709' | 'bt601-6-525' | 'bt601-6-625' | 'bt2020';

const KNOWN_MATRICES: Readonly<Record<string, ColourMatrix>> = {
  bt709: 'bt709',
  smpte170m: 'bt601-6-525',
  bt470bg: 'bt601-6-625',
  bt2020nc: 'bt2020',
  bt2020c: 'bt2020',
};

/** Below this height an untagged clip is treated as SD (BT.601), as players do. */
const HD_MIN_HEIGHT = 720;

/** The stream's matrix: its tag (ffprobe `color_space`), else a guess from the coded height. */
export function inputMatrix(colour: {
  readonly matrix: string | undefined;
  readonly height: number;
}): ColourMatrix {
  const known = colour.matrix === undefined ? undefined : KNOWN_MATRICES[colour.matrix];
  if (known !== undefined) return known;
  return colour.height < HD_MIN_HEIGHT ? 'bt601-6-525' : 'bt709';
}

/** One ffmpeg filter as data: a name and named (`k=v`) or positional options. */
export interface ColourStep {
  readonly name: string;
  readonly args: Readonly<Record<string, string>> | readonly string[];
}

/**
 * Filters that bring `matrix` to 8-bit BT.709. Deeper sources are dithered (Floyd–Steinberg)
 * so gradients do not band. HDR uses the BT.2020 form: primaries and matrix only, no tone map.
 */
export function toBt709Steps(matrix: ColourMatrix, deep: boolean): ColourStep[] {
  const convert: Record<string, string> = { all: 'bt709', iall: matrix, format: 'yuv420p' };
  if (deep) convert.dither = 'fsb';
  return [
    { name: 'format', args: [deep ? 'yuv420p10le' : 'yuv420p'] },
    { name: 'colorspace', args: convert },
  ];
}

/** ffprobe's colour tags of a video stream; undefined or 'unknown' when untagged. */
export interface StreamColour {
  /** `color_space`, e.g. bt709, smpte170m, bt470bg, bt2020nc. */
  readonly colorSpace?: string | undefined;
  /** `color_range`: tv (limited) or pc (full). */
  readonly colorRange?: string | undefined;
  /** `color_transfer`: arib-std-b67 (HLG) and smpte2084 (PQ) are HDR. */
  readonly colorTransfer?: string | undefined;
  /** Coded height: decides the guess for an untagged matrix. */
  readonly height: number;
}

/** Options for the `scale` filter that makes the still. */
export interface StillScaleColour {
  readonly in_color_matrix: string;
  readonly in_range: 'tv' | 'pc';
  /** JPEG (JFIF) is full-range BT.601; viewers assume it. */
  readonly out_range: 'full';
  readonly out_color_matrix: 'bt601';
}

export interface StillColour {
  /** Filters before the scale: the reel's HDR → SDR approximation; empty for SDR. */
  readonly steps: readonly ColourStep[];
  readonly scale: StillScaleColour;
}

/** Scale-filter names for each matrix (BT.601 525 and 625 lines share one matrix). */
const SCALE_MATRIX: Readonly<Record<ColourMatrix, string>> = {
  bt709: 'bt709',
  'bt601-6-525': 'smpte170m',
  'bt601-6-625': 'bt470bg',
  bt2020: 'bt2020',
};

const HDR_TRANSFERS: ReadonlySet<string> = new Set(['arib-std-b67', 'smpte2084']);

/**
 * How to turn a frame into a JPEG still with the colours the viewer of the reel sees: the
 * matrix and range are always given (never ffmpeg's `auto`, which ignores or misreads tags on
 * some paths), and HDR goes through the same approximation the reel uses.
 */
export function stillColour(colour: StreamColour): StillColour {
  const matrix = inputMatrix({ matrix: colour.colorSpace, height: colour.height });
  const in_range = colour.colorRange === 'pc' ? 'pc' : 'tv';
  const hdr = matrix === 'bt2020' || HDR_TRANSFERS.has(colour.colorTransfer ?? '');
  const scale = (in_color_matrix: string): StillScaleColour => ({
    in_color_matrix,
    in_range,
    out_range: 'full',
    out_color_matrix: 'bt601',
  });
  return hdr
    ? { steps: toBt709Steps('bt2020', true), scale: scale(SCALE_MATRIX.bt709) }
    : { steps: [], scale: scale(SCALE_MATRIX[matrix]) };
}

/** Scaler flags for stills: exact rounding, so a flat colour survives within ±1. */
export const STILL_SCALE_FLAGS = 'lanczos+accurate_rnd+full_chroma_int';
