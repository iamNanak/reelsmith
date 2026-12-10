import type { EngineError, Result } from '@reelsmith/schema';
import type { CaptionPresetSet } from '../domain/caption-presets.js';
import type { BrollStyle } from '../domain/broll-style.js';
import type { HookPresetSet } from '../domain/hook-presets.js';

/** The parsed files of one style folder (styles/<id>/). */
export interface StyleFiles {
  readonly id: string;
  /** template.json: the designer's Lottie export. */
  readonly template: unknown;
  /** slots.schema.json: what the agent may fill (JSON Schema 2020-12). */
  readonly slotSchema: unknown;
  /**
   * captions.json, checked, in design pixels, as a set of caption presets (one implicit
   * "default" when the file names none); absent when the style has none (the default design
   * is used). Each canvas scales a design like the rest of the style.
   */
  readonly captions?: CaptionPresetSet;
  /** hooks.json, checked, in design pixels: the style's hook card presets; absent when none. */
  readonly hooks?: HookPresetSet;
  /**
   * Each hook preset's parsed Lottie (`hooks/<name>.json`), by preset id, already checked for
   * slot:line-1..maxLines, hook.in/hold/out markers and the palettes' color: layers. Present
   * exactly when `hooks` is.
   */
  readonly hookTemplates?: Readonly<Record<string, unknown>>;
  /** broll.json, checked, in design pixels: the style's B-roll motion and looks; absent when none. */
  readonly broll?: BrollStyle;
  /** GUIDE.md: how an agent should plan this style (Markdown); absent when there is none. */
  readonly guide?: string;
}

/** Where styles come from (a folder on disk in production, memory in tests). */
export interface StyleSource {
  listStyleIds(): Promise<string[]>;
  /**
   * TEMPLATE_INVALID / SLOT_SCHEMA_INVALID when a file is missing or not JSON;
   * CAPTIONS_INVALID / FONT_MISSING when captions.json exists but is wrong;
   * HOOKS_INVALID when hooks.json is wrong, TEMPLATE_INVALID / TEMPLATE_SLOT_MISSING when a
   * hook preset's Lottie is missing or unusable; BROLL_STYLE_INVALID when broll.json is wrong.
   */
  readStyle(id: string): Promise<Result<StyleFiles, EngineError>>;
}
