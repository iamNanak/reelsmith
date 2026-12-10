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
  defaultAssetsDir,
  defaultModelsDir,
  type AssetFinisher,
  type AssetManifest,
  type AssetStore,
} from '@reelsmith/platform';
import { FONT_KIND, loadFontAssetManifest } from '@reelsmith/render';
import { EMOJI_KIND, emojiAssetManifest } from '@reelsmith/viz';
import type { AssetInstaller } from './ports/asset-installer.port.js';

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
