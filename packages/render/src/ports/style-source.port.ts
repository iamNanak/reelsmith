import type { EngineError, Result } from '@reelsmith/schema';

/** The parsed files of one style folder (styles/<id>/). */
export interface StyleFiles {
  readonly id: string;
  /** template.json: the designer's Lottie export. */
  readonly template: unknown;
  /** slots.schema.json: what the agent may fill (JSON Schema 2020-12). */
  readonly slotSchema: unknown;
}

/** Where styles come from (a folder on disk in production, memory in tests). */
export interface StyleSource {
  listStyleIds(): Promise<string[]>;
  /** TEMPLATE_INVALID / SLOT_SCHEMA_INVALID when a file is missing or not JSON. */
  readStyle(id: string): Promise<Result<StyleFiles, EngineError>>;
}
