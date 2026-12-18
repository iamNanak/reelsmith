import type { HookCue } from '../../domain/hook-cue.js';
import {
  hookHeaderFrame,
  type NumberMetrics,
  type PlacedHookHeader,
} from '../../domain/hook-header-frame.js';
import { defaultTheme } from '../../domain/visual-themes.js';
import type { DisplayListPainter, ImageSource } from '../../ports/display-list-painter.port.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaRegion, Surface } from '../../ports/surface.port.js';
import type { ThemeFont } from '../../ports/visual-frames.port.js';
import type { LayerPass, PassContext } from './layer-pass.js';

/** The hook card's header as placed, with what its frames need (motion item #13). */
export interface HookHeaderDraw {
  readonly header: PlacedHookHeader;
  readonly cue: Pick<HookCue, 'image' | 'count' | 'colors'>;
  /** The hook's visible output range: the header shows only inside it. */
  readonly visibleFromMs: number;
  readonly visibleToMs: number;
  /** Width of the number in its font (the painter's), px. */
  readonly measure: (text: string, fontPx: number) => number;
  readonly font: ThemeFont;
  readonly metrics?: NumberMetrics;
}

export interface HookHeaderPassInput {
  readonly surface: Surface;
  readonly painter: DisplayListPainter;
  /** Resolves the picture: `emoji:<code>` from the emoji pack, else the file's absolute path. */
  readonly images: ImageSource;
  readonly hook: HookHeaderDraw;
}

/**
 * The hook card's picture and count-up number, over the card's own Lottie (right after the
 * front cues, under emojis and captions). Drawn whenever the hook shows, a split screen too, as
 * the hook card is. A missing picture is skipped (the number still draws) and reported once.
 */
export class HookHeaderPass implements LayerPass {
  private last: { key: string; region: RgbaRegion | undefined } | undefined;
  private readonly missing = new Set<string>();

  constructor(private readonly input: HookHeaderPassInput) {}

  /** Picture refs the image source could not find, sorted. */
  get missingImages(): string[] {
    return [...this.missing].sort();
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    const { hook } = this.input;
    if (ctx.atMs < hook.visibleFromMs || ctx.atMs >= hook.visibleToMs) return;
    const region = this.paint(ctx.atMs - hook.visibleFromMs);
    if (region !== undefined) this.input.surface.drawLayer(region);
  }

  private paint(localMs: number): RgbaRegion | undefined {
    const { hook, painter, images } = this.input;
    const list = hookHeaderFrame({
      header: hook.header,
      cue: hook.cue,
      localMs,
      measure: hook.measure,
      font: hook.font,
      ...(hook.metrics === undefined ? {} : { metrics: hook.metrics }),
    });
    if (list.items.length === 0) return undefined;
    const key = JSON.stringify(list.items);
    if (this.last?.key === key) return this.last.region;
    const painted = painter.paintDisplayList({ list, theme: defaultTheme(), images });
    painted.missingImages.forEach((ref) => this.missing.add(ref));
    this.last = { key, region: painted.region };
    return painted.region;
  }
}
