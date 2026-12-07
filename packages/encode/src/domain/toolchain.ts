import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

export const REQUIRED_ENCODERS = ['h264_videotoolbox', 'aac_at'] as const;

/** Every filter the encode graphs use. */
export const REQUIRED_FILTERS = [
  'adelay',
  'afade',
  'aformat',
  'alphamerge',
  'amix',
  'anullsrc',
  'apad',
  'aresample',
  'asetpts',
  'asplit',
  'atrim',
  'colorspace',
  'concat',
  'crop',
  'fps',
  'gradients',
  'loudnorm',
  'scale',
  'select',
  'setpts',
  'setsar',
  'sidechaincompress',
  'vignette',
] as const;

export interface ToolchainInfo {
  readonly ffmpegVersion: string;
  readonly videoEncoder: (typeof REQUIRED_ENCODERS)[0];
  readonly audioEncoder: (typeof REQUIRED_ENCODERS)[1];
  readonly filters: readonly string[];
}

/** Raw stdout of `ffmpeg -version`, `-encoders` and `-filters`. */
export interface ToolchainListings {
  readonly version: string;
  readonly encoders: string;
  readonly filters: string;
}

/** Names in the second column of `-encoders` / `-filters` listings (`  V....D name  desc`). */
function listedNames(listing: string): Set<string> {
  const names = listing
    .split('\n')
    .map((line) => /^\s*[A-Z.]{2,6}\s+(\S+)\s/.exec(`${line} `)?.[1])
    .filter((name): name is string => name !== undefined);
  return new Set(names);
}

export function parseToolchain(listings: ToolchainListings): Result<ToolchainInfo, EngineError> {
  const encoders = listedNames(listings.encoders);
  const filters = listedNames(listings.filters);
  const missing = [
    ...REQUIRED_ENCODERS.filter((name) => !encoders.has(name)),
    ...REQUIRED_FILTERS.filter((name) => !filters.has(name)),
  ];
  if (missing.length > 0) {
    return err(
      engineError(
        'TOOL_MISSING',
        `This ffmpeg lacks what Reelsmith needs: ${missing.join(', ')}.`,
        'brew install ffmpeg (or brew upgrade ffmpeg) on a Mac.',
      ),
    );
  }
  const ffmpegVersion = /ffmpeg version (\S+)/.exec(listings.version)?.[1] ?? 'unknown';
  return ok({
    ffmpegVersion,
    videoEncoder: 'h264_videotoolbox',
    audioEncoder: 'aac_at',
    filters: [...REQUIRED_FILTERS],
  });
}
