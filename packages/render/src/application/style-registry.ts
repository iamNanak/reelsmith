import {
  canvasSize,
  closestKey,
  engineError,
  err,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { DEFAULT_CAPTION_DESIGN } from '../domain/caption-paint.js';
import { implicitPresetSet, type CaptionPresetSet } from '../domain/caption-presets.js';
import { BROLL_STYLE_DEFAULTS, type BrollStyle } from '../domain/broll-style.js';
import type { HookPresetSet } from '../domain/hook-presets.js';
import { translationSummary, type TranslationSummary } from '../domain/caption-translation-hint.js';
import { designSizeOf } from '../domain/frame-layout.js';
import type { Size } from '../domain/geometry.js';
import { isObject, stringField } from '../domain/lottie-json.js';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';

/** One caption preset a style offers, as listed to agents. */
export interface CaptionPresetSummary {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly isDefault: boolean;
  /** The preset's second (translated) line on the design canvas; absent when it has none. */
  readonly translation?: TranslationSummary;
}

/** One hook card preset a style offers (`style.slots.hook.preset`), as listed to agents. */
export interface HookPresetSummary {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** Colour set names (`hook.palette`); the preset's default first. */
  readonly palettes: readonly string[];
  /** Designer-named positions (`hook.position`), in order of preference; "auto" is also allowed. */
  readonly positions: readonly string[];
  /** Block centre y of each named position, in design pixels. */
  readonly positionY: Readonly<Record<string, number>>;
  /** Distance between line centres, in design pixels. */
  readonly lineStepPx: number;
  readonly maxChars: number;
  readonly maxLines: number;
  readonly defaultMs: number;
  readonly isDefault: boolean;
}

/** One B-roll transition a style offers (`broll[].transition`), as listed to agents. */
export interface BrollTransitionSummary {
  readonly id: string;
  readonly label: string;
  /** SFX id, or 'none'. */
  readonly sound: string;
}

/**
 * Every style the engine can render. Styles register themselves by existing: each source
 * (a styles folder on disk in production) lists its style folders, and the registry merges
 * the sources in order. Adding a style is adding a folder; nothing here or in the render core
 * changes. When two sources have the same id, the first source wins.
 */
export interface StyleSummary {
  readonly id: string;
  readonly title: string;
  /** The style's slots.schema.json (JSON Schema 2020-12); null when the style is broken. */
  readonly slots: unknown;
  /** The style's planning guide for agents (GUIDE.md, Markdown), when it has one. */
  readonly guide?: string;
  /** The caption presets the agent may pick; one implicit "default" when the style has none. */
  readonly captionPresets: readonly CaptionPresetSummary[];
  /** The hook card presets the agent may pick; empty when the style has no hooks.json. */
  readonly hookPresets: readonly HookPresetSummary[];
  /** The B-roll transitions the agent may pick; empty when the style has no broll.json. */
  readonly brollTransitions: readonly BrollTransitionSummary[];
  /** Why the style cannot render (TEMPLATE_INVALID, CAPTIONS_INVALID, FONT_MISSING, ...). */
  readonly problem?: EngineError;
}

export interface StyleRegistry extends StyleSource {
  /** Every readable style with its title (the slot schema's `title`, else its id). */
  summaries(): Promise<StyleSummary[]>;
  /**
   * Every style, broken ones included with their `problem`, so plan checks can report why a
   * style cannot render instead of "no such style". createRenderer's listStyles uses this.
   */
  catalog(): Promise<StyleSummary[]>;
}

async function owners(sources: readonly StyleSource[]): Promise<Map<string, StyleSource>> {
  const found = new Map<string, StyleSource>();
  for (const source of sources) {
    for (const id of await source.listStyleIds()) if (!found.has(id)) found.set(id, source);
  }
  return found;
}

function unknownStyle(id: string, known: readonly string[]): EngineError {
  const guess = closestKey(id, known);
  return engineError(
    'STYLE_UNKNOWN',
    `There is no style "${id}".`,
    guess === undefined
      ? `Available styles: ${known.join(', ') || 'none'}.`
      : `Did you mean \`${guess}\`?`,
  );
}

function presetSummaries(set: CaptionPresetSet, designSize: Size): CaptionPresetSummary[] {
  return [...set.presets].map(([id, entry]) => {
    const translation = translationSummary(entry.design, designSize);
    return {
      id,
      label: entry.label,
      ...(entry.description === undefined ? {} : { description: entry.description }),
      isDefault: id === set.defaultId,
      ...(translation === undefined ? {} : { translation }),
    };
  });
}

function hookSummaries(set: HookPresetSet | undefined): HookPresetSummary[] {
  if (set === undefined) return [];
  return Object.entries(set.presets).map(([id, preset]) => ({
    id,
    label: preset.label,
    ...(preset.description === undefined ? {} : { description: preset.description }),
    palettes: [
      preset.defaultPalette,
      ...Object.keys(preset.palettes).filter((name) => name !== preset.defaultPalette),
    ],
    positions: preset.positions.map((position) => position.name),
    positionY: Object.fromEntries(preset.positions.map((position) => [position.name, position.y])),
    lineStepPx: preset.lineStepPx,
    maxChars: preset.maxChars,
    maxLines: preset.maxLines,
    defaultMs: preset.defaultMs,
    isDefault: id === set.defaultPreset,
  }));
}

function brollSummaries(broll: BrollStyle | undefined): BrollTransitionSummary[] {
  if (broll === undefined) return [];
  return Object.entries(broll.transitions).map(([id, t]) => ({
    id,
    label: t.label,
    sound: t.sound,
  }));
}

/**
 * The transitions of the built-in B-roll look (BROLL_STYLE_DEFAULTS), which a style without
 * broll.json uses; its `brollTransitions` stay empty, so listings show these instead.
 */
export function builtInBrollTransitions(): BrollTransitionSummary[] {
  return brollSummaries(BROLL_STYLE_DEFAULTS);
}

function summary(style: StyleFiles): StyleSummary {
  const schema = style.slotSchema;
  const title = isObject(schema) ? stringField(schema, 'title') : undefined;
  const captionPresets = presetSummaries(
    style.captions ?? implicitPresetSet(DEFAULT_CAPTION_DESIGN),
    designSizeOf(style.template, canvasSize('9:16')),
  );
  const hookPresets = hookSummaries(style.hooks);
  const base = {
    id: style.id,
    title: title ?? style.id,
    slots: schema,
    captionPresets,
    hookPresets,
    brollTransitions: brollSummaries(style.broll),
  };
  return style.guide === undefined ? base : { ...base, guide: style.guide };
}

function catalogEntry(id: string, style: Result<StyleFiles, EngineError>): StyleSummary {
  if (style.ok) return summary(style.value);
  const problem = style.error;
  const empty = { captionPresets: [], hookPresets: [], brollTransitions: [] };
  return { id, title: id, slots: null, ...empty, problem };
}

export function createStyleRegistry(sources: readonly StyleSource[]): StyleRegistry {
  const listStyleIds = async () => [...(await owners(sources)).keys()].sort();
  const readStyle = async (id: string): Promise<Result<StyleFiles, EngineError>> => {
    const found = await owners(sources);
    const source = found.get(id);
    if (source === undefined) return err(unknownStyle(id, [...found.keys()].sort()));
    return source.readStyle(id);
  };
  return {
    listStyleIds,
    readStyle,
    async summaries() {
      const result: StyleSummary[] = [];
      for (const id of await listStyleIds()) {
        const style = await readStyle(id);
        if (style.ok) result.push(summary(style.value));
      }
      return result;
    },
    async catalog() {
      const result: StyleSummary[] = [];
      for (const id of await listStyleIds()) result.push(catalogEntry(id, await readStyle(id)));
      return result;
    },
  };
}
