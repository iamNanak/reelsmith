import type { Size } from '../domain/geometry.js';
import { padAndClip } from '../domain/alpha-bounds.js';
import type { DisplayListPainter } from '../ports/display-list-painter.port.js';
import type { BundledFont, FontFace } from '../ports/font-provider.port.js';
import type { CueAnimation, LayerPainter } from '../ports/layer-painter.port.js';
import { loadCkCue } from './canvaskit-cue.adapter.js';
import { createCkDisplayListPainter } from './canvaskit-display-list.adapter.js';
import { createStage, deleteStage, loadCanvasKit } from './canvaskit-runtime.adapter.js';
import { createCkText } from './canvaskit-text.adapter.js';

/**
 * The layer painter of the hybrid renderer (0006): CanvasKit (`bin/full`) draws Lottie cues
 * with Skottie and captions with Paragraph onto a transparent surface, using only the
 * bundled fonts and the style's own caption font (never system fonts), and returns just each
 * layer's bounding region for napi to blend. It also paints data-visual display lists with
 * the same fonts.
 */
export async function createCanvasKitPainter(options: {
  readonly fonts: readonly BundledFont[];
  /** Style and library fonts, registered under their real family names. */
  readonly faces?: readonly FontFace[];
  /** The output canvas, from `canvasSize()`. */
  readonly size: Size;
  /** The style's caption font, tried before the bundled fallbacks for captions. */
  readonly captionFont?: FontFace;
}): Promise<LayerPainter & DisplayListPainter> {
  const { fonts, size, captionFont } = options;
  const ck = await loadCanvasKit();
  const stage = createStage(ck, size);
  const text = createCkText(
    stage,
    captionFont === undefined ? { bundled: fonts } : { bundled: fonts, caption: captionFont },
    options.faces,
  );
  const cues: CueAnimation[] = [];
  const visuals = createCkDisplayListPainter(stage, text.fonts, text.match);
  return {
    paintDisplayList: (paint) => visuals.paintDisplayList(paint),
    measurer: text.measurer,
    measureCueText: (request) => text.measureCueText(request),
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
