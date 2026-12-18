import { performance } from 'node:perf_hooks';
import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';
import { createAjvSlotValidator } from './adapters/ajv-slot-validator.adapter.js';
import { createCanvasKitPainter } from './adapters/canvaskit-painter.adapter.js';
import { createFsFaceTrackSource } from './adapters/fs-face-track-source.adapter.js';
import { createFsFontProvider } from './adapters/fs-font-provider.adapter.js';
import { createFsImageSource } from './adapters/fs-image-source.adapter.js';
import { createFsStyleSource } from './adapters/fs-style-source.adapter.js';
import { napiCompositing } from './adapters/napi-blend-probe.js';
import { createNapiImageDecoder } from './adapters/napi-image-decoder.adapter.js';
import { createNapiGraphicsSurface } from './adapters/napi-graphics-surface.adapter.js';
import { createNapiSurface } from './adapters/napi-surface.adapter.js';
import { createBrollSounds, type BrollSounds } from './application/broll-sounds-for.js';
import { createRenderJob, type RenderFn } from './application/render-job.js';
import { createStyleCaptionBand, type StyleCaptionBand } from './application/style-caption-band.js';
import { createStyleRegistry, type StyleSummary } from './application/style-registry.js';
import { createValidateBroll, type ValidateBroll } from './application/validate-broll.js';
import { createValidateStyleSlots } from './application/validate-style-slots.js';
import { DEFAULT_CAPTION_DESIGN } from './domain/caption-paint.js';
import type { BrollClipSource } from './ports/broll-clip.port.js';
import type { ImageSource } from './ports/display-list-painter.port.js';
import type { ImageDecoder } from './ports/image-decoder.port.js';
import type { VisualFrameFn } from './ports/visual-frames.port.js';
import type { EmojiFrameFn } from './ports/emoji-frames.port.js';
import { createFsEmojiImages } from './adapters/fs-emoji-images.adapter.js';

export interface RendererDeps {
  /** Folder of style folders (`<stylesDir>/<id>/template.json`, `slots.schema.json`). */
  readonly stylesDir: string;
  /** Bundled fonts; defaults to this package's assets/fonts. */
  readonly fontsDir?: string;
  /** Library families downloaded on demand (the asset store's `fonts` folder). */
  readonly installedFontsDir?: string;
  /** @reelsmith/viz's frame function; without it plan.visuals are skipped with a warning. */
  readonly visualFrames?: VisualFrameFn;
  /** Images that display lists refer to; by default pictures on disk by absolute path. */
  readonly images?: ImageSource;
  /** Decodes B-roll pictures; defaults to the napi adapter (createNapiImageDecoder). */
  readonly imageDecoder?: ImageDecoder;
  /** Emoji pops: viz's template and where the emoji pack's files are; without it pops are skipped. */
  readonly emojis?: {
    readonly frames: EmojiFrameFn;
    /** The asset store's emoji folder. */
    readonly dir: string;
    /** Code → file under `dir` (viz's emojiFileName). */
    readonly fileFor: (code: string) => string;
  };
  /**
   * Reads B-roll clips (video, animated GIF/WebP) as frames; mcp adapts encode's openBrollClip.
   * Without it a plan with a clip fails with BROLL_CLIPS_MISSING before frame 0.
   */
  readonly brollClips?: BrollClipSource;
}

export interface Renderer {
  readonly render: RenderFn;
  listStyles(): Promise<StyleSummary[]>;
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
  /**
   * Where a style's captions can appear on a canvas (its tallest page), for plan checks that
   * keep visuals clear of them; undefined when the style cannot be read.
   */
  readonly captionBox: StyleCaptionBand;
  /** B-roll checks that need the style or the probed files; plan_edit and render share them. */
  readonly validateBroll: ValidateBroll;
  /**
   * The B-roll entry sounds as plan SFX (source time), for the encoder, which fixes its SFX
   * before render draws. `soundIds` are the installed sound ids; [] for a plan without B-roll.
   */
  brollSounds(
    plan: EditPlan,
    analysis: Analysis,
    soundIds: readonly string[],
  ): ReturnType<BrollSounds>;
}

/**
 * The render engine with its default adapters: the hybrid renderer from 0006 (napi composites,
 * CanvasKit draws Lottie cues, captions and visuals), styles, fonts and face tracks from disk.
 * mcp's container is the only caller in production.
 */
export function createRenderer(deps: RendererDeps): Renderer {
  const styles = createStyleRegistry([createFsStyleSource({ stylesDir: deps.stylesDir })]);
  const validateStyleSlots = createValidateStyleSlots({
    styles,
    validator: createAjvSlotValidator(),
    captionDesign: DEFAULT_CAPTION_DESIGN,
  });
  const validateBroll = createValidateBroll({ styles });
  // Band compositing and the speaker skip only where this Skia build blends a frame over
  // itself exactly (arm64); elsewhere whole frames, as before the speed steps (0006 point 7).
  const compositing = napiCompositing();
  const render = createRenderJob({
    styles,
    validateStyleSlots,
    validateBroll,
    fonts: createFsFontProvider(deps),
    createPainter: createCanvasKitPainter,
    createSurface: (size) => createNapiSurface(size, { bands: compositing.bands }),
    createGraphicsSurface: createNapiGraphicsSurface,
    skipSpeakerOverOwnFootage: compositing.skipSpeakerOverOwnFootage,
    captionDesign: DEFAULT_CAPTION_DESIGN,
    faceTracks: createFsFaceTrackSource(),
    ...(deps.visualFrames === undefined ? {} : { visualFrames: deps.visualFrames }),
    images:
      deps.images ?? createFsImageSource(deps.emojis === undefined ? {} : { emoji: deps.emojis }),
    imageDecoder: deps.imageDecoder ?? createNapiImageDecoder(),
    ...(deps.emojis === undefined
      ? {}
      : { emojiFrames: deps.emojis.frames, emojiImages: createFsEmojiImages(deps.emojis) }),
    ...(deps.brollClips === undefined ? {} : { brollClips: deps.brollClips }),
    now: () => performance.now(),
  });
  const captionBox = createStyleCaptionBand({ styles, fallback: DEFAULT_CAPTION_DESIGN });
  const listStyles = () => styles.catalog();
  const sounds = createBrollSounds({ styles });
  const brollSounds = (plan: EditPlan, analysis: Analysis, soundIds: readonly string[]) =>
    sounds(plan, analysis, soundIds);
  return { render, listStyles, validateStyleSlots, captionBox, validateBroll, brollSounds };
}
