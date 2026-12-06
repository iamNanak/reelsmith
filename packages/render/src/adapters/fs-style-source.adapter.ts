import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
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

/** Reads styles from `<stylesDir>/<id>/template.json` and `slots.schema.json`. */
export function createFsStyleSource(deps: { stylesDir: string }): StyleSource {
  return {
    async listStyleIds() {
      const entries = await readdir(deps.stylesDir, { withFileTypes: true }).catch(() => []);
      return entries
        .filter((entry) => entry.isDirectory() && STYLE_ID.test(entry.name))
        .map((entry) => entry.name)
        .sort();
    },
    async readStyle(id): Promise<Result<StyleFiles, EngineError>> {
      const dir = join(deps.stylesDir, id);
      const template = await readJson(join(dir, 'template.json'), (detail) =>
        engineError('TEMPLATE_INVALID', `Style "${id}": template.json unreadable: ${detail}`),
      );
      if (!template.ok) return template;
      const slotSchema = await readJson(join(dir, 'slots.schema.json'), (detail) =>
        engineError(
          'SLOT_SCHEMA_INVALID',
          `Style "${id}": slots.schema.json unreadable: ${detail}`,
        ),
      );
      if (!slotSchema.ok) return slotSchema;
      return ok({ id, template: template.value, slotSchema: slotSchema.value });
    },
  };
}
