import { readdir, readFile } from 'node:fs/promises';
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
const DEFAULT_FONTS_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));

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

async function readLibraryFont(dir: string, file: string) {
  const path = join(dir, LIBRARY, file);
  try {
    return ok(new Uint8Array(await readFile(path)));
  } catch {
    return err(
      engineError('FONT_MISSING', `The library font ${file} is missing from ${dir}.`, REINSTALL),
    );
  }
}

export function createFsFontProvider(deps: { stylesDir: string; fontsDir?: string }): FontProvider {
  const fontsDir = deps.fontsDir ?? DEFAULT_FONTS_DIR;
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
    libraryFont: (file) => readLibraryFont(fontsDir, file),
  };
}
