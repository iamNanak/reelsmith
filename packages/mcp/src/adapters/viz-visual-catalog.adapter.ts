import { defaultCaptionBox } from '@reelsmith/render';
import { canvasSize } from '@reelsmith/schema';
import { findVisualMoments, listTemplates, validateVisual } from '@reelsmith/viz';
import type { VisualCatalog } from '../ports/catalog.port.js';

export interface VizVisualCatalogDeps {
  /**
   * render's `Renderer.captionBox` (the style's own caption band, for the plan's caption preset
   * and tweaks). Without it every style gets render's default caption band, which is what fake
   * mode's styles use.
   */
  readonly captionBox?: VisualCatalog['captionBox'];
}

const defaultBand: VisualCatalog['captionBox'] = (_styleId, canvas) =>
  Promise.resolve(defaultCaptionBox(canvas));

/**
 * VisualCatalog on @reelsmith/viz. viz is pure (no I/O, no binaries), so fake and real mode
 * both use it: plan_edit checks visuals the same way in tool tests and in production. Visuals
 * are checked clear of the caption band render lays captions out in.
 */
export function createVizVisualCatalog(deps: VizVisualCatalogDeps = {}): VisualCatalog {
  return {
    listTemplates: () =>
      listTemplates().map((template) => ({
        id: template.id,
        summary: template.summary,
        layouts: [...template.layouts],
        example: template.example,
      })),
    validate: (visual, { canvas, captionBox, appUi }) =>
      validateVisual(visual, {
        size: canvasSize(canvas),
        ...(captionBox === undefined ? {} : { captionBox }),
        ...(appUi === undefined ? {} : { appUi }),
      }),
    captionBox: deps.captionBox ?? defaultBand,
    findMoments: (words) => findVisualMoments(words),
  };
}
