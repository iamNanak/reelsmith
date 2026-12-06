import type { Analysis, EditPlan, PlanIssue } from '@reelsmith/schema';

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

/** Bundled background music that a plan's `audio.music.trackId` can name. */
export interface MusicLibrary {
  listTrackIds(): Promise<string[]>;
}
