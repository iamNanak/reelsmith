// Checks on a style folder that need no render: the files parse, the template's fonts ship in
// fonts/, captions.json is JSON, caption text on plates and pills has enough contrast, and the
// caption fonts fit the caption band's height bound. Slots, binders and markers are checked
// through render's public API (the same validation plan_edit runs) once there is an analysis to
// bind them to.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import {
  createAjvSlotValidator,
  createFsStyleSource,
  createValidateStyleSlots,
} from '@reelsmith/render';
import type { Analysis, EditPlan } from '@reelsmith/schema';
import { skipped, verdict, type CheckResult } from '../golden/harness/checks/check-result.js';
import { captionFontExtents, contrastCheck, fontExtentCheck } from './caption-checks.js';

/** fName of every font the Lottie template names (`fonts.list[].fName`). */
export function templateFonts(template: unknown): string[] {
  const fonts = (template as { fonts?: { list?: unknown } } | null)?.fonts?.list;
  if (!Array.isArray(fonts)) return [];
  return fonts.flatMap((font: unknown) => {
    const name = (font as { fName?: unknown } | null)?.fName;
    return typeof name === 'string' ? [name] : [];
  });
}

/** Render looks style fonts up by file name without extension, from `<style>/fonts/`. */
function checkFonts(named: readonly string[], fontsDir: string): CheckResult {
  if (named.length === 0)
    return verdict('fonts', { pass: true, detail: 'the template names no fonts' });
  if (!existsSync(fontsDir))
    return skipped(
      'fonts',
      `warning: no fonts/ folder; ${named.join(', ')} fall back to bundled Noto Sans`,
    );
  const files = new Set(
    readdirSync(fontsDir)
      .filter((name) => /^\.(ttf|otf)$/i.test(extname(name)))
      .map((name) => name.slice(0, -extname(name).length)),
  );
  const missing = named.filter((name) => !files.has(name));
  const detail =
    missing.length === 0
      ? `fonts/ has ${named.join(', ')}`
      : `fonts/ is missing ${missing.map((name) => `${name}.ttf`).join(', ')} named in template.json`;
  return verdict('fonts', { pass: missing.length === 0, detail });
}

function checkCaptionsFile(file: string): CheckResult {
  if (!existsSync(file)) return skipped('captions.json', 'none; the default caption look is used');
  try {
    JSON.parse(readFileSync(file, 'utf8'));
    return verdict('captions.json', { pass: true, detail: 'parses (render checks its fields)' });
  } catch (error) {
    const detail = `not valid JSON: ${error instanceof Error ? error.message : String(error)}`;
    return verdict('captions.json', { pass: false, detail });
  }
}

/** Folder, template.json and slots.schema.json, fonts and captions.json. */
export async function checkStyleFolder(stylesDir: string, id: string): Promise<CheckResult[]> {
  const dir = join(stylesDir, id);
  if (!existsSync(dir))
    return [verdict('folder', { pass: false, detail: `${dir} does not exist` })];
  const style = await createFsStyleSource({ stylesDir }).readStyle(id);
  if (!style.ok)
    return [
      verdict('files', { pass: false, detail: `${style.error.code}: ${style.error.message}` }),
      checkCaptionsFile(join(dir, 'captions.json')),
    ];
  const { captions } = style.value;
  return [
    verdict('files', { pass: true, detail: 'template.json and slots.schema.json parse' }),
    checkFonts(templateFonts(style.value.template), join(dir, 'fonts')),
    checkCaptionsFile(join(dir, 'captions.json')),
    ...(captions === undefined
      ? []
      : [contrastCheck(captions), fontExtentCheck(captionFontExtents(dir))]),
  ];
}

/** Slots against slots.schema.json, binders' text layers and in/hold/out markers in the template. */
export async function checkStyleSlots(
  stylesDir: string,
  req: { plan: EditPlan; analysis: Analysis },
): Promise<CheckResult> {
  const styles = createFsStyleSource({ stylesDir });
  const validate = createValidateStyleSlots({ styles, validator: createAjvSlotValidator() });
  const errors = (await validate(req.plan, req.analysis)).filter(
    (issue) => issue.severity === 'error',
  );
  const detail =
    errors.length === 0
      ? 'slots, binders, text layers and markers match the template'
      : errors.map((issue) => `${issue.code}: ${issue.message}`).join('; ');
  return verdict('slots', { pass: errors.length === 0, detail });
}
