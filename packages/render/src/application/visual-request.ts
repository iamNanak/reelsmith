import type { CanvasSize } from '@reelsmith/schema';
import type { Rect } from '../domain/geometry.js';
import type { VisualFrameRequest } from '../ports/visual-frames.port.js';
import type { ScheduledVisual } from './visual-setup.js';

/** Where every visual of a render is drawn: the canvas and the captions' box. */
export interface VisualPlace {
  readonly size: CanvasSize;
  readonly captionBox?: Rect;
}

/** What viz is asked for one scheduled visual at output time `atMs`. */
export function visualRequest(
  item: ScheduledVisual,
  atMs: number,
  place: VisualPlace,
): VisualFrameRequest {
  const { visual, theme, window, words, exitByMs, speakerBoxes, faceBox, family, beatsMs } = item;
  const { size, captionBox } = place;
  return {
    visual,
    theme,
    size,
    atMs,
    window,
    words,
    ...(exitByMs === undefined ? {} : { exitByMs }),
    ...(captionBox === undefined ? {} : { captionBox }),
    ...(speakerBoxes === undefined ? {} : { speakerBoxes }),
    ...(faceBox === undefined ? {} : { faceBox }),
    ...(family === undefined ? {} : { family }),
    ...(beatsMs === undefined ? {} : { beatsMs }),
  };
}
