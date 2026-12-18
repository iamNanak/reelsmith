import type { CanvasSize } from '@reelsmith/schema';
import type { Rect } from '../../domain/geometry.js';
import { defaultTheme } from '../../domain/visual-themes.js';
import type { DisplayListPainter, ImageSource } from '../../ports/display-list-painter.port.js';
import type { EmojiFrameFn } from '../../ports/emoji-frames.port.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaRegion, Surface } from '../../ports/surface.port.js';
import type { ScheduledEmoji } from '../emoji-setup.js';
import type { LayerPass, PassContext } from './layer-pass.js';

export interface EmojiPassInput {
  readonly surface: Surface;
  readonly painter: DisplayListPainter;
  readonly frames: EmojiFrameFn;
  readonly images: ImageSource;
  readonly size: CanvasSize;
  readonly emojis: readonly ScheduledEmoji[];
  /** Where the captions sit; pops go just above them. */
  readonly captionBox?: Rect;
}

/** The scheduled pop's optional placement fields, forwarded to viz as they are. */
function placedBy(emoji: ScheduledEmoji) {
  return {
    ...(emoji.faceBox === undefined ? {} : { faceBox: emoji.faceBox }),
    ...(emoji.faceCore === undefined ? {} : { faceCore: emoji.faceCore }),
    ...(emoji.exitByMs === undefined ? {} : { exitByMs: emoji.exitByMs }),
    ...(emoji.beside === undefined ? {} : { beside: emoji.beside }),
  };
}

/** Longest a pop can be on screen; frames outside it are skipped without asking viz. */
const MAX_POP_MS = 2000;

/**
 * Emoji pops: asks viz for each pop's display list this frame and paints it over the footage
 * and visuals, under the captions. Not drawn during a split or a face-circle (the visual owns the
 * frame and the face is shrunk into the circle). An unchanged list reuses its region.
 */
export class EmojiPass implements LayerPass {
  private readonly last = new Map<number, { key: string; region: RgbaRegion | undefined }>();
  private readonly withoutRoom = new Set<number>();
  private readonly missing = new Set<string>();

  constructor(private readonly input: EmojiPassInput) {}

  /** Words whose pop found no spot clear of the face, sorted. */
  get noRoom(): number[] {
    return [...this.withoutRoom].sort((a, b) => a - b);
  }

  get missingImages(): string[] {
    return [...this.missing].sort();
  }

  render(_frame: RgbaFrame, ctx: PassContext): void {
    if (ctx.split !== undefined || ctx.faceCircle !== undefined) return;
    for (const emoji of this.input.emojis) {
      if (ctx.atMs < emoji.pop.atMs || ctx.atMs >= emoji.pop.atMs + MAX_POP_MS) continue;
      const region = this.paint(emoji, ctx.atMs);
      if (region !== undefined) this.input.surface.drawLayer(region);
    }
  }

  private paint(emoji: ScheduledEmoji, atMs: number): RgbaRegion | undefined {
    const { size } = this.input;
    const captionBox = emoji.captionBox ?? this.input.captionBox;
    const list = this.input.frames({
      pop: emoji.pop,
      atMs,
      size,
      ...(captionBox === undefined ? {} : { captionBox }),
      ...placedBy(emoji),
    });
    if (list.noRoom === true) this.withoutRoom.add(emoji.pop.word);
    if (list.items.length === 0) return undefined;
    const key = JSON.stringify(list.items);
    const previous = this.last.get(emoji.pop.word);
    if (previous?.key === key) return previous.region;
    const painted = this.input.painter.paintDisplayList({
      list,
      theme: defaultTheme(),
      images: this.input.images,
    });
    painted.missingImages.forEach((ref) => this.missing.add(ref));
    this.last.set(emoji.pop.word, { key, region: painted.region });
    return painted.region;
  }
}
