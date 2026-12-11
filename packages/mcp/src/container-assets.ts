/**
 * Composition root, asset part: one asset store on the user's computer for every optional
 * asset kind. Fonts come from render's library index, models from analyze's catalog, music
 * from encode's catalogue (the store fetches the original, encode's finisher cuts and levels
 * it). Files land in the per-OS assets folder (REELSMITH_ASSETS_DIR overrides), models in
 * REELSMITH_MODELS_DIR when it is set, where analyze already looks.
 */
import { join } from 'node:path';
import { MODEL_KIND, modelAssetManifest } from '@reelsmith/analyze';
import {
  createMusicFinisher,
  findMusicTools,
  MUSIC_KIND,
  musicAssetManifest,
  readMusicCatalog,
} from '@reelsmith/encode';
import {
  createNodeAssetStore,
  createNodeHttpClient,
  defaultAssetsDir,
  defaultModelsDir,
  type AssetFinisher,
  type AssetManifest,
  type AssetStore,
} from '@reelsmith/platform';
import { FONT_KIND, loadFontAssetManifest } from '@reelsmith/render';
import { EMOJI_KIND, emojiAssetManifest } from '@reelsmith/viz';
import { createBrollLibrary } from './adapters/broll/broll-library.adapter.js';
import { createFakeBrollLibrary } from './adapters/fakes/fake-broll-library.adapter.js';
import type { ServerConfig } from './domain/config.js';
import { createFolderSource } from './adapters/broll/folder-broll.adapter.js';
import { createFakeBrollGenerator } from './adapters/fakes/fake-broll-generator.adapter.js';
import { createFakeReceiptSource } from './adapters/fakes/fake-receipt-source.adapter.js';
import { createRealReceiptDesk } from './adapters/receipts/receipt-desk.adapter.js';
import type { BrollGenerator } from './ports/broll-generator.port.js';
import type { ReceiptSource } from './ports/receipt-source.port.js';
import { createOpenverseSource } from './adapters/broll/openverse-broll.adapter.js';
import type { AssetInstaller } from './ports/asset-installer.port.js';
import type { BrollLibrary } from './ports/broll-library.port.js';
import type { BrollResearchKit } from './ports/broll-research.port.js';
import { createResearchKit } from './container-research.js';

type Env = Readonly<Record<string, string | undefined>>;

export interface AssetDirs {
  readonly root: string;
  /** Downloaded font families, at their library index paths (render's installedFontsDir). */
  readonly fonts: string;
  readonly models: string;
  /** Originals in `originals/`, processed tracks next to them (encode's music library). */
  readonly music: string;
  /** The Noto Emoji pack for emoji pops (render's emoji images). */
  readonly emoji: string;
}

export function assetDirsFor(env: Env, homeDir: string): AssetDirs {
  const options = { env, home: homeDir };
  const root = defaultAssetsDir(options);
  return {
    root,
    fonts: join(root, 'fonts'),
    models: defaultModelsDir(options),
    music: join(root, 'music'),
    emoji: join(root, 'emoji'),
  };
}

export interface RealAssetOptions {
  /** How ffmpeg and ffprobe are found for music processing (the container's lookup). */
  readonly findBinary?: (name: string) => Promise<string | undefined>;
}

async function openStore(dirs: AssetDirs, options: RealAssetOptions): Promise<AssetStore> {
  // A broken font index or music catalogue is a packaging bug; render and encode report it on use.
  const fonts = await loadFontAssetManifest();
  const music = readMusicCatalog();
  const manifests: AssetManifest[] = [
    modelAssetManifest(),
    ...(fonts.ok ? [fonts.value] : []),
    ...(music.ok ? [musicAssetManifest(music.value)] : []),
    emojiAssetManifest(),
  ];
  const finishers: Record<string, AssetFinisher> = {};
  if (music.ok) {
    const tools = () => findMusicTools(options.findBinary);
    finishers[MUSIC_KIND] = createMusicFinisher({ catalog: music.value, tools });
  }
  return createNodeAssetStore({
    manifests,
    root: dirs.root,
    dirs: {
      [FONT_KIND]: dirs.fonts,
      [MODEL_KIND]: dirs.models,
      [MUSIC_KIND]: dirs.music,
      [EMOJI_KIND]: dirs.emoji,
    },
    finishers,
  });
}

/** The real asset store, opened on first use (reading the font index is async). */
export function createRealAssetInstaller(
  dirs: AssetDirs,
  options: RealAssetOptions = {},
): AssetInstaller {
  let store: Promise<AssetStore> | undefined;
  const opened = () => (store ??= openStore(dirs, options));
  return {
    list: async () => (await opened()).list(),
    ensure: async (ids, ensureOptions) => (await opened()).ensure(ids, ensureOptions),
  };
}

export interface BrollOptions {
  readonly real: boolean;
  readonly env: Env;
  readonly homeDir: string;
  readonly config: Pick<ServerConfig, 'brollDir' | 'brollWeb'> &
    Partial<Pick<ServerConfig, 'home'>>;
}

/**
 * B-roll pictures: the user's folder (REELSMITH_BROLL_DIR), then CC0 web pictures cached in
 * `<assets>/broll` unless REELSMITH_BROLL_WEB=0; deterministic fakes in fake mode.
 */
export function createBrollFor(options: BrollOptions): BrollLibrary {
  if (!options.real) return createFakeBrollLibrary();
  const folder = createFolderSource({ dir: options.config.brollDir });
  if (!options.config.brollWeb) return createBrollLibrary({ folder });
  const http = createNodeHttpClient({ env: options.env });
  const cacheDir = join(assetDirsFor(options.env, options.homeDir).root, 'broll');
  return createBrollLibrary({ folder, web: createOpenverseSource({ http, cacheDir }) });
}

/**
 * The B-roll director's sources: pictures (above), public receipts saved with their
 * provenance in `<assets>/receipts` (REELSMITH_META_TOKEN turns Instagram on), and AI
 * generation, which is off: a fake in both modes until it is approved.
 */
export function createBrollKit(options: BrollOptions): {
  broll: BrollLibrary;
  receipts: ReceiptSource;
  generator: BrollGenerator;
  brollResearch?: BrollResearchKit;
} {
  const broll = createBrollFor(options);
  const generator = createFakeBrollGenerator();
  const home = options.config.home;
  // Rides along to Services until the lead lists it in container.ts (docs/proposals).
  const research =
    home === undefined
      ? {}
      : { brollResearch: createResearchKit({ real: options.real, home, env: options.env }) };
  if (!options.real) return { broll, receipts: createFakeReceiptSource(), generator, ...research };
  const receipts = createRealReceiptDesk({
    http: createNodeHttpClient({ env: options.env }),
    recordDir: join(assetDirsFor(options.env, options.homeDir).root, 'receipts'),
    metaToken: options.env['REELSMITH_META_TOKEN'],
  });
  return { broll, receipts, generator, ...research };
}
