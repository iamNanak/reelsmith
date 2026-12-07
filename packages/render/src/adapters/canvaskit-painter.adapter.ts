import { CANVAS_9X16, type Size } from '../domain/geometry.js';
import { padAndClip } from '../domain/alpha-bounds.js';
import type { BundledFont } from '../ports/font-provider.port.js';
import type { CueAnimation, LayerPainter } from '../ports/layer-painter.port.js';
import { loadCkCue } from './canvaskit-cue.adapter.js';
import { createStage, deleteStage, loadCanvasKit } from './canvaskit-runtime.adapter.js';
import { createCkText } from './canvaskit-text.adapter.js';

/**
 * The layer painter of the hybrid renderer (0006): CanvasKit (`bin/full`) draws Lottie cues
 * with Skottie and captions with Paragraph onto a transparent surface, using only the
 * bundled fonts, and returns just each layer's bounding region for napi to blend.
 */
export async function createCanvasKitPainter(
  fonts: readonly BundledFont[],
  size: Size = CANVAS_9X16,
): Promise<LayerPainter> {
  const ck = await loadCanvasKit();
  const stage = createStage(ck, size);
  const text = createCkText(stage, fonts);
  const cues: CueAnimation[] = [];
  return {
    measurer: text.measurer,
    missingGlyphs: (value) => text.missingGlyphs(value),
    loadCue(template) {
      const cue = loadCkCue(stage, template);
      if (cue.ok) cues.push(cue.value);
      return cue;
    },
    paintCaption(paint) {
      const box = padAndClip(paint.box, 0, size);
      if (box === undefined || paint.runs.length === 0) return undefined;
      return { box, data: text.paint({ ...paint, box }) };
    },
    dispose() {
      cues.splice(0).forEach((cue) => {
        cue.dispose();
      });
      text.dispose();
      deleteStage(stage);
    },
  };
}
