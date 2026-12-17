import type {
  Analysis,
  Canvas,
  Captions,
  EditPlan,
  PlanIssue,
  TranscriptWord,
  Visual,
} from '@reelsmith/schema';
import type { BrollMediaMap } from './broll-probe.port.js';

/** Shaped after `validateStyleSlots` and `validateBroll` in @reelsmith/render (0003, 0014). */
export interface SlotValidator {
  validate(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
  /**
   * The B-roll checks that need the style or the probed files (BROLL_CLIP_SHORT,
   * BROLL_LOW_RES, BROLL_TRANSITION_UNKNOWN, ...): the same ones render runs before drawing.
   * Items without an entry in `media` skip the file checks.
   */
  validateBroll(plan: EditPlan, analysis: Analysis, media: BrollMediaMap): Promise<PlanIssue[]>;
}

/**
 * A preset's second (translated) caption line on the style's design canvas; shaped after
 * render's `TranslationSummary`. `charsPerLine` is an estimate for agents writing translations.
 */
interface TranslationInfo {
  readonly sizePx: number;
  readonly charsPerLine: number;
  readonly maxLines: number;
}

/** One caption preset of a style (`captions.preset`); shaped after render's `CaptionPresetSummary`. */
interface CaptionPresetInfo {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly isDefault: boolean;
  /** Its second line for `captions.translation`; absent when the preset cannot draw one. */
  readonly translation?: TranslationInfo;
}

/**
 * One hook card preset of a style (`style.slots.hook.preset`, decision 0013); shaped after
 * render's `HookPresetSummary`.
 */
export interface HookPresetInfo {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** Colour set names (`hook.palette`), the preset's default first. */
  readonly palettes: readonly string[];
  /** Named positions (`hook.position`) in order of preference; "auto" is always allowed too. */
  readonly positions: readonly string[];
  /** Block centre y of each named position, in design pixels (a 1080×1920 canvas). */
  readonly positionY?: Readonly<Record<string, number>>;
  /** Distance between line centres, in design pixels. */
  readonly lineStepPx?: number;
  readonly maxChars: number;
  readonly maxLines: number;
  readonly defaultMs: number;
  readonly isDefault: boolean;
}

/** One B-roll transition (`broll[].transition`); shaped after render's `BrollTransitionSummary`. */
export interface BrollTransitionInfo {
  readonly id: string;
  readonly label: string;
  /** Its entry sound: an SFX id, or "none". */
  readonly sound: string;
}

/** Shaped after `listStyles` in @reelsmith/render (0003). */
export interface StyleInfo {
  readonly id: string;
  readonly title: string;
  /** JSON Schema for the style's slots. */
  readonly slots: unknown;
  /** The style's planning guide (GUIDE.md, Markdown) that agents must follow; absent if none. */
  readonly guide?: string;
  /** The presets `captions.preset` can name; the default is marked. */
  readonly captionPresets: readonly CaptionPresetInfo[];
  /** The hook card presets `style.slots.hook.preset` can name; empty when the style has none. */
  readonly hookPresets: readonly HookPresetInfo[];
  /**
   * The transitions `broll[].transition` can name. A style without its own B-roll look
   * (broll.json) gets render's built-in one and `brollBuiltIn`; a broken style gets none.
   */
  readonly brollTransitions: readonly BrollTransitionInfo[];
  readonly brollBuiltIn?: boolean;
}

export interface StyleCatalog {
  listStyles(): Promise<StyleInfo[]>;
}

/** A catalogue music track (`audio.music.trackId`); CC0, fetched on demand. */
export interface MusicTrackInfo {
  readonly id: string;
  readonly title: string;
  readonly moods: readonly string[];
  readonly bpm: number;
  /** First beat of the track, under one beat long; with `bpm` it places every beat. */
  readonly firstBeatMs: number;
  /** How clearly the grid stands out; under encode's CLEAR_BEAT_STRENGTH nothing snaps to it. */
  readonly beatStrength?: number;
  readonly durationMs: number;
  /** Downloaded and processed on this machine; render needs it installed. */
  readonly installed: boolean;
  /** Size of the original download, in bytes. */
  readonly sizeBytes: number;
}

/** Background music a plan's `audio.music.trackId` can name: every catalogue track. */
export interface MusicLibrary {
  listTracks(): Promise<MusicTrackInfo[]>;
  /** The install_assets call that installs these tracks (said in plan_edit and list_assets). */
  installCall(trackIds: readonly string[]): string;
}

/** One bundled asset (a colour LUT or a sound effect) the plan can name by id. */
export interface AssetInfo {
  readonly id: string;
  readonly title: string;
  /** Sounds: whoosh, swoosh, impact, pop, riser, ui-click, tick or ding. */
  readonly category?: string;
  readonly durationMs?: number;
  /** Sounds: where the sound is loudest, ms from its start. */
  readonly peakAtMs?: number;
  /** Sounds: an old id that plays the same file as this kit id. */
  readonly aliasOf?: string;
}

/** encode's owned LUTs (`grade.lutId`) and sound effects (`audio.sfx[].trackId`). */
export interface AssetCatalog {
  listLuts(): Promise<AssetInfo[]>;
  listSounds(): Promise<AssetInfo[]>;
}

/** A data-visual template the plan's `visuals[].template` can name (shaped after viz). */
export interface VisualTemplateInfo {
  readonly id: string;
  readonly summary: string;
  readonly layouts: readonly string[];
  /** Sample `data` that passes the template's slot schema. */
  readonly example: Readonly<Record<string, unknown>>;
}

/** A transcript span a visual could show (viz `VisualMoment`). */
export interface VisualMomentInfo {
  readonly startWord: number;
  readonly endWord: number;
  readonly kind: string;
  readonly template: string;
  readonly text: string;
  readonly reason: string;
  readonly numbers?: readonly number[];
  readonly places?: readonly string[];
}

/** A rectangle on the output frame, in frame pixels. */
export interface FrameBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The plan's caption preset and tweaks, and whether it draws a translation. */
type CaptionBandChoice = Pick<Captions, 'preset' | 'tweaks'> & {
  readonly bilingual?: boolean;
};

/** The frame one visual is checked on. */
export interface VisualFrameCheck {
  readonly canvas: Canvas;
  /** Where captions can appear on it (`captionBox`); absent when the reel has no captions. */
  readonly captionBox?: FrameBox;
  /**
   * What the vertical apps cover with their own UI, as shares of the frame (9:16 only); a
   * visual's content under it gets VISUAL_UNDER_APP_UI (a warning).
   */
  readonly appUi?: { readonly top: number; readonly right: number };
}

/** @reelsmith/viz for plan_edit and find_visual_moments, with render's caption band. */
export interface VisualCatalog {
  listTemplates(): VisualTemplateInfo[];
  /**
   * Every problem with one visual on one frame; paths are relative to the visual. A visual
   * that reaches into `captionBox` gets OUTSIDE_SAFE_AREA. Limitation: on canvases other than
   * 9:16, render moves the captions off the speaker's face at render time when they would
   * cover it, through encode's per-frame reframe crop, which only exists once the clip is
   * rendered. Visuals are checked against the unmoved band and plan_edit warns
   * VISUAL_CAPTIONS_MAY_MOVE (domain/visual-issues.ts).
   */
  validate(visual: Visual, frame: VisualFrameCheck): PlanIssue[];
  /**
   * Where a style's captions can appear on a canvas: render's caption band (its tallest page,
   * from the style's captions.json and design canvas) for the plan's caption preset and tweaks
   * when given, else the style's default preset; undefined when the style is unreadable. An
   * unknown preset gives the default band (plan checks report it), never an error. `bilingual`
   * (the plan draws a translation) adds the style's translation block under the lines.
   */
  captionBox(
    styleId: string,
    canvas: Canvas,
    captions?: CaptionBandChoice,
  ): Promise<FrameBox | undefined>;
  findMoments(words: readonly TranscriptWord[]): VisualMomentInfo[];
}
