import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { parseFontLibraryIndex } from '../domain/font-library-index.js';
import type { BundledFont, FontProvider, FontRole } from '../ports/font-provider.port.js';

/** The fonts shipped in packages/render/assets/fonts (OFL; see SOURCES.md there). */
const BUNDLED: readonly (readonly [FontRole, string])[] = [
  ['latin', 'NotoSans-Bold.ttf'],
  ['devanagari', 'NotoSansDevanagari-Bold.ttf'],
  ['emoji', 'NotoEmoji-Variable.ttf'],
];

/** src/adapters/ and dist/adapters/ both sit two levels below the package root. */
export const DEFAULT_FONTS_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));

const FONT_FILE = /^\.(ttf|otf)$/i;
/** The font library (OFL / Apache-2.0; see SOURCES.md): `library/index.json` and its files. */
const LIBRARY = 'library';
const REINSTALL = 'Reinstall Reelsmith; the fonts ship with @reelsmith/render.';

async function readBundled(dir: string, role: FontRole, file: string) {
  try {
    return ok<BundledFont>({ role, bytes: new Uint8Array(await readFile(join(dir, file))) });
  } catch {
    return err(
      engineError('FONT_MISSING', `The bundled font ${file} is missing from ${dir}.`, REINSTALL),
    );
  }
}

async function readStyleFonts(dir: string): Promise<Map<string, Uint8Array>> {
  const names = await readdir(dir).catch(() => []);
  const fonts = new Map<string, Uint8Array>();
  for (const name of names.filter((file) => FONT_FILE.test(extname(file))).sort()) {
    const bytes = await readFile(join(dir, name)).catch(() => undefined);
    if (bytes !== undefined) fonts.set(name.slice(0, -extname(name).length), new Uint8Array(bytes));
  }
  return fonts;
}

async function readIndex(dir: string) {
  const path = join(dir, LIBRARY, 'index.json');
  try {
    return parseFontLibraryIndex(JSON.parse(await readFile(path, 'utf8')) as unknown);
  } catch {
    return err(
      engineError('FONT_INDEX_INVALID', `The font library index ${path} is unreadable.`, REINSTALL),
    );
  }
}

/** The bundled library first, then the downloaded fonts folder. */
function libraryDirs(fontsDir: string, installedDir: string | undefined): string[] {
  const bundled = join(fontsDir, LIBRARY);
  return installedDir === undefined ? [bundled] : [bundled, installedDir];
}

async function readLibraryFont(dirs: readonly string[], file: string) {
  for (const dir of dirs) {
    const bytes = await readFile(join(dir, file)).catch(() => undefined);
    if (bytes !== undefined) return ok(new Uint8Array(bytes));
  }
  return err(
    engineError(
      'FONT_MISSING',
      `The library font ${file} is missing from ${dirs.join(' and ')}.`,
      'Install its family again with install_assets (bundled families: reinstall Reelsmith).',
    ),
  );
}

async function hasLibraryFont(dirs: readonly string[], face: { file: string; size: number }) {
  for (const dir of dirs) {
    const info = await stat(join(dir, face.file)).catch(() => undefined);
    if (info?.size === face.size) return true;
  }
  return false;
}

export interface FsFontProviderDeps {
  readonly stylesDir: string;
  /** Bundled fonts; defaults to this package's assets/fonts. */
  readonly fontsDir?: string;
  /**
   * Where library families downloaded on demand live (the asset store's `fonts` folder, files
   * at their index paths). Left out, only the bundled families are installed.
   */
  readonly installedFontsDir?: string;
}

export function createFsFontProvider(deps: FsFontProviderDeps): FontProvider {
  const fontsDir = deps.fontsDir ?? DEFAULT_FONTS_DIR;
  const dirs = libraryDirs(fontsDir, deps.installedFontsDir);
  return {
    async bundled(): Promise<Result<readonly BundledFont[], EngineError>> {
      const fonts: BundledFont[] = [];
      for (const [role, file] of BUNDLED) {
        const font = await readBundled(fontsDir, role, file);
        if (!font.ok) return font;
        fonts.push(font.value);
      }
      return ok(fonts);
    },
    styleFonts: (styleId) => readStyleFonts(join(deps.stylesDir, styleId, 'fonts')),
    libraryIndex: () => readIndex(fontsDir),
    libraryFont: (file) => readLibraryFont(dirs, file),
    hasLibraryFont: (face) => hasLibraryFont(dirs, face),
  };
}
