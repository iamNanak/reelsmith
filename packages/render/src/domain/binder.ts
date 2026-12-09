import type {
  Analysis,
  EditPlan,
  EngineError,
  PlanIssue,
  Result,
  Timeline,
} from '@reelsmith/schema';
import type { CuePlacement } from './cue-placement.js';
import type { CueRequest } from './cue-schedule.js';
import type { CueLayer, HookCue } from './hook-cue.js';
import type { HookPresetSet } from './hook-presets.js';
import type { JsonObject } from './lottie-json.js';
import type { TextFitRule } from './text-fit.js';

/**
 * The slot-binder contract. A binder is the built-in code a style names in its
 * slots.schema.json (`x-reelsmith.binder`) to turn one slot into animation cues.
 */
export interface BinderConfig {
  /** The binder's name, e.g. 'anchored-text'. */
  readonly binder: string;
  /** The slot in plan.style.slots, e.g. 'featured'. */
  readonly slot: string;
  /** The template text layer it fills, without the `slot:` prefix, e.g. 'hero'. */
  readonly textLayer: string;
  /**
   * `x-reelsmith.fitWidthPx` / `minSizePx`, read for every binder: shrink the text layer to
   * fit its box (text-fit.ts).
   */
  readonly fit?: TextFitRule;
  /** `x-reelsmith.placement`, read for every binder: place the cue from the head (cue-placement.ts). */
  readonly placement?: CuePlacement;
  /**
   * True when each of the binder's cues plays its own Lottie (the hook binder: one file per
   * preset, checked when the style is read), so the style's template.json is not checked for
   * this slot's text layer or markers.
   */
  readonly ownTemplate?: boolean;
}

export interface BindInput {
  readonly slots: unknown;
  readonly timeline: Timeline;
  readonly analysis: Analysis;
  /**
   * The plan's per-word caption overrides. Featured spoken text ignores them (it shows the
   * transcript word) but keeps `captions.replace` fixes, which the timeline text already holds.
   */
  readonly captionOverrides: EditPlan['captions']['overrides'];
  /** The style's hooks.json presets; the hook binder needs them, others ignore them. */
  readonly hooks?: HookPresetSet;
  /**
   * The plan's caption highlight colour (its preset with tweaks, as render resolves it), for a
   * hook palette of "captions". The default caption design's when absent.
   */
  readonly captionHighlight?: string;
}

export interface BoundCue extends CueRequest {
  readonly texts: Readonly<Record<string, string>>;
  /** Where it is painted; 'back' (behind the speaker) when absent. */
  readonly layer?: CueLayer;
  /** Present on the hook card cue only (hook-binder.ts). */
  readonly hook?: HookCue;
}

export interface BindResult {
  readonly cues: readonly BoundCue[];
  readonly issues: readonly PlanIssue[];
}

export interface SlotBinder<C extends BinderConfig = BinderConfig> {
  readonly name: string;
  /** Reads the slot's `x-reelsmith` note; SLOT_SCHEMA_INVALID when it is incomplete. */
  readConfig(slot: string, property: JsonObject, note: JsonObject): Result<C, EngineError>;
  /** Turns the plan's entries for the slot into cues, with plan issues at plan paths. */
  bind(input: BindInput, config: C): BindResult;
}
