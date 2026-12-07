import { performance } from 'node:perf_hooks';
import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import { createAjvSlotValidator } from './adapters/ajv-slot-validator.adapter.js';
import { createCanvasKitPainter } from './adapters/canvaskit-painter.adapter.js';
import { createFsFontProvider } from './adapters/fs-font-provider.adapter.js';
import { createFsStyleSource } from './adapters/fs-style-source.adapter.js';
import { createNapiSurface } from './adapters/napi-surface.adapter.js';
import { createRenderJob, type RenderFn } from './application/render-job.js';
import { createValidateStyleSlots } from './application/validate-style-slots.js';
import { DEFAULT_CAPTION_LOOK } from './domain/caption-paint.js';
import { isObject, stringField } from './domain/lottie-json.js';
import type { StyleSource } from './ports/style-source.port.js';

export interface RendererDeps {
  /** Folder of style folders (`<stylesDir>/<id>/template.json`, `slots.schema.json`). */
  readonly stylesDir: string;
  /** Bundled fonts; defaults to this package's assets/fonts. */
  readonly fontsDir?: string;
}

export interface StyleSummary {
  readonly id: string;
  readonly title: string;
  /** The style's slots.schema.json (JSON Schema 2020-12). */
  readonly slots: unknown;
}

export interface Renderer {
  readonly render: RenderFn;
  listStyles(): Promise<StyleSummary[]>;
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
}

async function listStyles(styles: StyleSource): Promise<StyleSummary[]> {
  const summaries: StyleSummary[] = [];
  for (const id of await styles.listStyleIds()) {
    const style = await styles.readStyle(id);
    if (!style.ok) continue;
    const schema = style.value.slotSchema;
    const title = isObject(schema) ? stringField(schema, 'title') : undefined;
    summaries.push({ id, title: title ?? id, slots: schema });
  }
  return summaries;
}

/**
 * The render engine with its default adapters: the hybrid renderer from 0006 (napi composites,
 * CanvasKit draws Lottie cues and captions), styles and fonts from disk. mcp's container is
 * the only caller in production.
 */
export function createRenderer(deps: RendererDeps): Renderer {
  const styles = createFsStyleSource({ stylesDir: deps.stylesDir });
  const validateStyleSlots = createValidateStyleSlots({
    styles,
    validator: createAjvSlotValidator(),
  });
  const render = createRenderJob({
    styles,
    validateStyleSlots,
    fonts: createFsFontProvider(deps),
    createPainter: (fonts) => createCanvasKitPainter(fonts),
    createSurface: createNapiSurface,
    look: DEFAULT_CAPTION_LOOK,
    now: () => performance.now(),
  });
  return { render, listStyles: () => listStyles(styles), validateStyleSlots };
}
