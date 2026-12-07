import { canvasSize } from '@reelsmith/schema';
import { findVisualMoments, listTemplates, validateVisual } from '@reelsmith/viz';
import type { VisualCatalog } from '../ports/catalog.port.js';

/**
 * VisualCatalog on @reelsmith/viz. viz is pure (no I/O, no binaries), so fake and real mode
 * both use it: plan_edit checks visuals the same way in tool tests and in production.
 */
export function createVizVisualCatalog(): VisualCatalog {
  return {
    listTemplates: () =>
      listTemplates().map((template) => ({
        id: template.id,
        summary: template.summary,
        layouts: [...template.layouts],
        example: template.example,
      })),
    validate: (visual, canvas) => validateVisual(visual, { size: canvasSize(canvas) }),
    findMoments: (words) => findVisualMoments(words),
  };
}
