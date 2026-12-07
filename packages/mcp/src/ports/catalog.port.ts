import type {
  Analysis,
  Canvas,
  EditPlan,
  PlanIssue,
  TranscriptWord,
  Visual,
} from '@reelsmith/schema';

/** Shaped after `validateStyleSlots` in @reelsmith/render (0003). */
export interface SlotValidator {
  validate(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
}

/** Shaped after `listStyles` in @reelsmith/render (0003). */
export interface StyleInfo {
  readonly id: string;
  readonly title: string;
  /** JSON Schema for the style's slots. */
  readonly slots: unknown;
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
  readonly durationMs: number;
  /** Downloaded and processed on this machine; render needs it installed. */
  readonly installed: boolean;
  /** Size of the original download, in bytes. */
  readonly sizeBytes: number;
}

/** Background music a plan's `audio.music.trackId` can name: every catalogue track. */
export interface MusicLibrary {
  listTracks(): Promise<MusicTrackInfo[]>;
  /** The command that installs these tracks (said in plan_edit warnings and render errors). */
  fetchCommand(trackIds: readonly string[]): string;
}

/** One bundled asset (a colour LUT or a sound effect) the plan can name by id. */
export interface AssetInfo {
  readonly id: string;
  readonly title: string;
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

/** @reelsmith/viz for plan_edit and find_visual_moments: pure, no I/O. */
export interface VisualCatalog {
  listTemplates(): VisualTemplateInfo[];
  /** Every problem with one visual on one canvas; paths are relative to the visual. */
  validate(visual: Visual, canvas: Canvas): PlanIssue[];
  findMoments(words: readonly TranscriptWord[]): VisualMomentInfo[];
}
