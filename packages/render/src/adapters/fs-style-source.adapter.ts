import { access, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canvasSize, engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { parseBrollStyle, type BrollStyle } from '../domain/broll-style.js';
import { parseCaptionPresets, type CaptionPresetSet } from '../domain/caption-presets.js';
import { designSizeOf } from '../domain/frame-layout.js';
import { parseHookPresets, type HookPresetSet } from '../domain/hook-presets.js';
import { checkHookTemplate } from '../domain/hook-template-check.js';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';

/** Style ids are folder names: lowercase letters, digits and dashes. */
const STYLE_ID = /^[a-z0-9-]{1,40}$/;

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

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
): Promise<Result<CaptionPresetSet | undefined, EngineError>> {
  const { id } = style;
  const path = join(dir, 'captions.json');
  if (!(await exists(path))) return ok(undefined);
  const json = await readJson(path, (detail) =>
    engineError('CAPTIONS_INVALID', `Style "${id}": captions.json unreadable: ${detail}`),
  );
  if (!json.ok) return json;
  const fontFiles = await readdir(join(dir, 'fonts')).catch(() => []);
  // Checked on the style's design canvas, the same one prepareRender lays the style out on.
  const designSize = designSizeOf(style.template, canvasSize('9:16'));
  return parseCaptionPresets(json.value, { styleId: id, fontFiles, designSize });
}

type HookFiles = Pick<StyleFiles, 'hooks' | 'hookTemplates'>;

/** Every hook preset's Lottie, read and checked; TEMPLATE_INVALID when one is missing or wrong. */
async function readHookTemplates(
  dir: string,
  style: { id: string; hooks: HookPresetSet },
): Promise<Result<Record<string, unknown>, EngineError>> {
  const templates: Record<string, unknown> = {};
  for (const [presetId, preset] of Object.entries(style.hooks.presets)) {
    const json = await readJson(join(dir, preset.file), (detail) =>
      engineError(
        'TEMPLATE_INVALID',
        `Style "${style.id}": ${preset.file} (hook preset "${presetId}") unreadable: ${detail}`,
        "Every hook preset in hooks.json needs its Lottie file in the style's hooks/ folder.",
      ),
    );
    if (!json.ok) return json;
    const problem = checkHookTemplate(json.value, { styleId: style.id, presetId, preset });
    if (problem !== undefined) return err(problem);
    templates[presetId] = json.value;
  }
  return ok(templates);
}

/** hooks.json and its preset Lotties when the style has them: {} when absent, an error when wrong. */
async function readHooks(
  dir: string,
  style: { id: string; template: unknown },
): Promise<Result<HookFiles, EngineError>> {
  const { id } = style;
  const path = join(dir, 'hooks.json');
  if (!(await exists(path))) return ok({});
  const json = await readJson(path, (detail) =>
    engineError('HOOKS_INVALID', `Style "${id}": hooks.json unreadable: ${detail}`),
  );
  if (!json.ok) return json;
  const designSize = designSizeOf(style.template, canvasSize('9:16'));
  const hooks = parseHookPresets(json.value, { styleId: id, designSize });
  if (!hooks.ok) return hooks;
  const hookTemplates = await readHookTemplates(dir, { id, hooks: hooks.value });
  if (!hookTemplates.ok) return hookTemplates;
  return ok({ hooks: hooks.value, hookTemplates: hookTemplates.value });
}

/** broll.json when the style has one: undefined when absent, an error when wrong. */
async function readBroll(
  dir: string,
  id: string,
): Promise<Result<BrollStyle | undefined, EngineError>> {
  const path = join(dir, 'broll.json');
  if (!(await exists(path))) return ok(undefined);
  const json = await readJson(path, (detail) =>
    engineError('BROLL_STYLE_INVALID', `Style "${id}": broll.json unreadable: ${detail}`),
  );
  return json.ok ? parseBrollStyle(json.value, { styleId: id }) : json;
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
  const hooks = await readHooks(dir, { id, template: template.value });
  if (!hooks.ok) return hooks;
  const broll = await readBroll(dir, id);
  if (!broll.ok) return broll;
  const guide = await readGuide(dir);
  return ok({
    id,
    template: template.value,
    slotSchema: slotSchema.value,
    ...(captions.value === undefined ? {} : { captions: captions.value }),
    ...hooks.value,
    ...(broll.value === undefined ? {} : { broll: broll.value }),
    ...(guide === undefined ? {} : { guide }),
  });
}

/**
 * Reads styles from `<stylesDir>/<id>/template.json`, `slots.schema.json` and, when present,
 * `captions.json` (checked against the files in `<id>/fonts/`), `hooks.json` (with each preset's
 * `hooks/<name>.json` Lottie), `broll.json` and `GUIDE.md`.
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
