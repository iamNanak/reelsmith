import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { AudioEncoderId, EncoderId } from './encoder-args.js';

/** The OS the encoder runs on; it decides which encoders are allowed and preferred. */
export type HostOs = 'darwin' | 'win32' | 'linux';

/**
 * Video encoders to try, best first. Never x264 (GPL): VideoToolbox on macOS, Media
 * Foundation then OpenH264 on Windows, OpenH264 on Linux.
 */
export const VIDEO_ENCODER_PREFERENCE: Readonly<Record<HostOs, readonly EncoderId[]>> = {
  darwin: ['h264_videotoolbox'],
  win32: ['h264_mf', 'libopenh264'],
  linux: ['libopenh264'],
};

export const AUDIO_ENCODER_PREFERENCE: Readonly<Record<HostOs, readonly AudioEncoderId[]>> = {
  darwin: ['aac_at'],
  win32: ['aac'],
  linux: ['aac'],
};

const INSTALL_HINT: Readonly<Record<HostOs, string>> = {
  darwin: 'brew install ffmpeg (or brew upgrade ffmpeg) on a Mac.',
  win32: 'Install an FFmpeg build with Media Foundation (h264_mf) or OpenH264 and put it on PATH.',
  linux: 'Install an FFmpeg build with OpenH264 (libopenh264) and put it on PATH.',
};

/** Every filter the encode graphs use. */
export const REQUIRED_FILTERS = [
  'acompressor',
  'adelay',
  'aeval',
  'afade',
  'afftdn',
  'aformat',
  'alphamerge',
  'ametadata',
  'amix',
  'anullsink',
  'anullsrc',
  'apad',
  'aresample',
  'aselect',
  'asetnsamples',
  'asetpts',
  'asplit',
  'astats',
  'atrim',
  'blackdetect',
  'colorchannelmixer',
  'colorspace',
  'concat',
  'crop',
  'curves',
  'deesser',
  'equalizer',
  'fps',
  'gblur',
  'gradients',
  'highpass',
  'loudnorm',
  'lutyuv',
  'metadata',
  'nullsink',
  'overlay',
  'pad',
  'scale',
  'scdet',
  'select',
  'setpts',
  'setsar',
  'sidechaincompress',
  'silencedetect',
  'split',
  'tpad',
  'vignette',
  'volumedetect',
] as const;

export interface ToolchainInfo {
  readonly ffmpegVersion: string;
  readonly videoEncoder: EncoderId;
  readonly audioEncoder: AudioEncoderId;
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
    .split(/\r?\n/)
    .map((line) => /^\s*[A-Z.]{2,6}\s+(\S+)\s/.exec(`${line} `)?.[1])
    .filter((name): name is string => name !== undefined);
  return new Set(names);
}

/** The OS's allowed video encoders that this ffmpeg lists, best first. */
export function listedVideoEncoders(listing: string, os: HostOs): EncoderId[] {
  const names = listedNames(listing);
  return VIDEO_ENCODER_PREFERENCE[os].filter((name) => names.has(name));
}

function missingParts(listings: ToolchainListings, os: HostOs): string[] {
  const encoders = listedNames(listings.encoders);
  const filters = listedNames(listings.filters);
  const video = VIDEO_ENCODER_PREFERENCE[os];
  const audio = AUDIO_ENCODER_PREFERENCE[os];
  return [
    ...(video.some((name) => encoders.has(name)) ? [] : [video.join(' or ')]),
    ...(audio.some((name) => encoders.has(name)) ? [] : [audio.join(' or ')]),
    ...REQUIRED_FILTERS.filter((name) => !filters.has(name)),
  ];
}

/**
 * Checks the listings for an allowed encoder pair and every filter. The video encoder is the
 * first listed one; checkToolchain then confirms it really opens (a listed Media Foundation
 * encoder can still be missing from the OS).
 */
export function parseToolchain(
  listings: ToolchainListings,
  os: HostOs,
): Result<ToolchainInfo, EngineError> {
  const missing = missingParts(listings, os);
  const [videoEncoder] = listedVideoEncoders(listings.encoders, os);
  const names = listedNames(listings.encoders);
  const audioEncoder = AUDIO_ENCODER_PREFERENCE[os].find((name) => names.has(name));
  if (missing.length > 0 || videoEncoder === undefined || audioEncoder === undefined) {
    return err(
      engineError(
        'TOOL_MISSING',
        `This ffmpeg lacks what Reelsmith needs: ${missing.join(', ')}.`,
        INSTALL_HINT[os],
      ),
    );
  }
  const ffmpegVersion = /ffmpeg version (\S+)/.exec(listings.version)?.[1] ?? 'unknown';
  return ok({ ffmpegVersion, videoEncoder, audioEncoder, filters: [...REQUIRED_FILTERS] });
}

/** Node's `process.platform` as a HostOs: anything that is not macOS or Windows is Linux-like. */
export function hostOs(platform: string): HostOs {
  if (platform === 'darwin' || platform === 'win32') return platform;
  return 'linux';
}
