import { luminance, measureBackdrop } from '../../domain/caption-backdrop.js';
import type { CaptionLayout } from '../../domain/caption-layout.js';
import type { CaptionLook } from '../../domain/caption-paint.js';
import { scrimAlpha, scrimRegion, scrimTextRect } from '../../domain/caption-scrim.js';
import { parseHexColor } from '../../domain/display-color.js';
import type { Rect, Size } from '../../domain/geometry.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaRegion } from '../../ports/surface.port.js';

/** Where a canvas rect shows on the footage frame, through the camera's view. */
function onFootage(rect: Rect, canvas: Size, view: Rect | undefined): Rect {
  if (view === undefined) return rect;
  const sx = view.width / canvas.width;
  const sy = view.height / canvas.height;
  const { x, y, width, height } = rect;
  return { x: view.x + x * sx, y: view.y + y * sy, width: width * sx, height: height * sy };
}

/**
 * The adaptive scrim of each caption page, decided once, on the first frame the page is drawn
 * (a render draws every frame in order, so that is the page's first frame; pages never cross a
 * hard cut, so that frame stands for the whole page). Undefined for a page that needs none.
 */
export class CaptionScrims {
  private readonly pages = new Map<number, RgbaRegion | undefined>();
  private readonly inkLuminance: number;
  private readonly lightInk: boolean;

  constructor(private readonly look: CaptionLook) {
    const [r, g, b] = parseHexColor(look.textColor) ?? [255, 255, 255, 255];
    this.inkLuminance = luminance(r, g, b);
    this.lightInk = this.inkLuminance > 0.3;
  }

  /** The page's scrim; measured from `frame` under `view` the first time the page is asked. */
  regionFor(page: number, layout: CaptionLayout, at: { frame: RgbaFrame; view?: Rect }) {
    if (this.pages.has(page)) return this.pages.get(page);
    const region = this.measure(layout, at.frame, at.view);
    this.pages.set(page, region);
    return region;
  }

  private measure(layout: CaptionLayout, frame: RgbaFrame, view: Rect | undefined) {
    const { look } = this;
    const text = scrimTextRect(layout, look);
    const backdrop = measureBackdrop(frame, onFootage(text, look.frame, view), this.inkLuminance);
    const alpha = scrimAlpha(backdrop, look);
    if (alpha === 0) return undefined;
    const shape = { text, fontPx: layout.fontPx, frame: look.frame, alpha };
    return scrimRegion({ ...shape, lightInk: this.lightInk });
  }
}
