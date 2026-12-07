import { access, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canvasSize, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { parseCaptionLook } from '../domain/caption-look.js';
import type { CaptionDesign } from '../domain/caption-paint.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';

/** Style ids are folder names: lowercase letters, digits and dashes. */
const STYLE_ID = /^[a-z0-9-]{1,40}$/;

async function readJson(
  path: string,
  onError: (detail: string) => EngineError,
): Promise<Result<unknown, EngineError>> {
  try {
    return ok(JSON.parse(await readFile(path, 'utf8')) as unknown);
  } catch (cause) {
    return err(onError(cause instanceof Error ? cause.message : String(cause)));
  }
}

/** captions.json when the style has one: undefined when absent, an error when wrong. */
async function readCaptions(
  dir: string,
  style: { id: string; template: unknown },
): Promise<Result<CaptionDesign | undefined, EngineError>> {
  const { id } = style;
  const path = join(dir, 'captions.json');
  const present = await access(path).then(
    () => true,
    () => false,
  );
  if (!present) return ok(undefined);
  const json = await readJson(path, (detail) =>
    engineError('CAPTIONS_INVALID', `Style "${id}": captions.json unreadable: ${detail}`),
  );
  if (!json.ok) return json;
  const fontFiles = await readdir(join(dir, 'fonts')).catch(() => []);
  // Checked on the style's design canvas, the same one prepareRender lays the style out on.
  const designSize = designSizeOf(style.template, canvasSize('9:16'));
  return parseCaptionLook(json.value, { styleId: id, fontFiles, designSize });
}

/** GUIDE.md, the style's planning guide for agents, when the style has one. */
async function readGuide(dir: string): Promise<string | undefined> {
  const text = await readFile(join(dir, 'GUIDE.md'), 'utf8').catch(() => undefined);
  return text === undefined || text.trim() === '' ? undefined : text;
}

async function readFiles(dir: string, id: string): Promise<Result<StyleFiles, EngineError>> {
  const template = await readJson(join(dir, 'template.json'), (detail) =>
    engineError('TEMPLATE_INVALID', `Style "${id}": template.json unreadable: ${detail}`),
  );
  if (!template.ok) return template;
  const slotSchema = await readJson(join(dir, 'slots.schema.json'), (detail) =>
    engineError('SLOT_SCHEMA_INVALID', `Style "${id}": slots.schema.json unreadable: ${detail}`),
  );
  if (!slotSchema.ok) return slotSchema;
  const captions = await readCaptions(dir, { id, template: template.value });
  if (!captions.ok) return captions;
  const guide = await readGuide(dir);
  return ok({
    id,
    template: template.value,
    slotSchema: slotSchema.value,
    ...(captions.value === undefined ? {} : { captions: captions.value }),
    ...(guide === undefined ? {} : { guide }),
  });
}

/**
 * Reads styles from `<stylesDir>/<id>/template.json`, `slots.schema.json` and, when present,
 * `captions.json` (checked against the files in `<id>/fonts/`) and `GUIDE.md`.
 */
export function createFsStyleSource(deps: { stylesDir: string }): StyleSource {
  return {
    async listStyleIds() {
      const entries = await readdir(deps.stylesDir, { withFileTypes: true }).catch(() => []);
      return entries
        .filter((entry) => entry.isDirectory() && STYLE_ID.test(entry.name))
        .map((entry) => entry.name)
        .sort();
    },
    readStyle: (id) => readFiles(join(deps.stylesDir, id), id),
  };
}
