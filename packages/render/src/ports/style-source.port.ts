import type { EngineError, Result } from '@reelsmith/schema';
import type { CaptionDesign } from '../domain/caption-paint.js';

/** The parsed files of one style folder (styles/<id>/). */
export interface StyleFiles {
  readonly id: string;
  /** template.json: the designer's Lottie export. */
  readonly template: unknown;
  /** slots.schema.json: what the agent may fill (JSON Schema 2020-12). */
  readonly slotSchema: unknown;
  /**
   * captions.json, checked, in design pixels; absent when the style has none (the default
   * design is used). Each canvas scales it like the rest of the style.
   */
  readonly captions?: CaptionDesign;
  /** GUIDE.md: how an agent should plan this style (Markdown); absent when there is none. */
  readonly guide?: string;
}

/** Where styles come from (a folder on disk in production, memory in tests). */
export interface StyleSource {
  listStyleIds(): Promise<string[]>;
  /**
   * TEMPLATE_INVALID / SLOT_SCHEMA_INVALID when a file is missing or not JSON;
   * CAPTIONS_INVALID / FONT_MISSING when captions.json exists but is wrong.
   */
  readStyle(id: string): Promise<Result<StyleFiles, EngineError>>;
}
