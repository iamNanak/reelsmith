import type { CanvasSize, PlanIssue, WordAnchor } from '@reelsmith/schema';
import { formatPath } from '@reelsmith/schema';
import type { z } from 'zod';
import { entranceSlot } from './slots.js';
import type { DisplayItem } from './display-list.js';
import type { Motion } from './motion.js';
import type { Box, VizLayout } from './safe-area.js';
import type { VizTheme } from './theme.js';

/** A problem in a visual, written so the agent can fix it (same shape as plan issues). */
export type VizIssue = PlanIssue;

/** Everything a template needs to lay out one frame. */
export interface FrameContext {
  /** Where the template draws, already moved by the entry animation. */
  readonly box: Box;
  readonly size: CanvasSize;
  readonly layout: VizLayout;
  readonly theme: VizTheme;
  readonly motion: Motion;
  /** 4% of the frame height: no text is smaller. */
  readonly minTextPx: number;
  /** Preferred label size: the minimum on tall frames, larger on wide ones. */
  readonly bodyPx: number;
  /** Records a readability problem (text too long). A no-op while rendering. */
  readonly report: (issue: VizIssue) => void;
}

/** What a template author writes, typed by the template's own data. */
export interface TemplateSpec<D> {
  /** Kebab-case id the agent writes in `template`, e.g. "comparison-bars". */
  readonly id: string;
  /** One line for the agent: what it shows and the data it needs. */
  readonly summary: string;
  /** Placement modes this template supports; the first is the default. */
  readonly layouts: readonly [VizLayout, ...VizLayout[]];
  /** The slot schema `data` must match. */
  readonly slots: z.ZodType<D>;
  /** Sample `data` that passes the slot schema: shown to the agent and used by contract tests. */
  readonly example: Readonly<Record<string, unknown>>;
  /** Checks beyond the schema (one highlight, unknown place names). */
  readonly check?: (data: D) => VizIssue[];
  /** Display items for one frame. Pure: same input, same output. */
  readonly frame: (data: D, ctx: FrameContext) => DisplayItem[];
  /**
   * The ids `data.actions[].target` may name (e.g. `left`/`right`, item labels). Absent: the
   * template takes no targets and the target check is skipped.
   */
  readonly actionTargets?: (data: D) => readonly string[];
  /** Checks that need the visual's words (e.g. a piece's word inside the anchor). */
  readonly anchorChecks?: (data: D, anchor: WordAnchor) => VizIssue[];
  /** Full-screen on the plain white stage (domain/stage.ts) instead of the theme's fill. */
  readonly stage?: boolean;
}

/** A registered template with its data type erased; data is parsed on every call. */
export interface VisualTemplate {
  readonly id: string;
  readonly summary: string;
  readonly layouts: readonly VizLayout[];
  readonly slots: z.ZodType;
  readonly example: Readonly<Record<string, unknown>>;
  readonly stage?: boolean;
  /** Slot-schema and template checks; empty when the data is usable. */
  readonly validate: (data: unknown) => VizIssue[];
  /** Display items for one frame; empty when the data does not parse. */
  readonly frame: (data: unknown, ctx: FrameContext) => DisplayItem[];
  /** The action targets the data offers; undefined when the data does not parse. */
  readonly actionTargets?: (data: unknown) => readonly string[] | undefined;
  /** Checks against the visual's anchor; empty when the data does not parse. */
  readonly anchorChecks?: (data: unknown, anchor: WordAnchor) => VizIssue[];
}

/** Turns zod issues into issues under `data`. */
function slotIssues(error: z.ZodError): VizIssue[] {
  return error.issues.map((issue) => ({
    severity: 'error' as const,
    code: 'SLOT_INVALID',
    path: formatPath(['data', ...issue.path]),
    message: issue.message,
    hint: 'Fix this field to match the template slot schema.',
  }));
}

/**
 * Splits a named `entrance` off plain-object data: render reads it from `visual.data`, so
 * templates never see it. Anything else (no key, not an object) passes through unchanged. A
 * template whose own slots define `entrance` would lose it here; none does today.
 */
function splitEntrance(data: unknown): { rest: unknown; issues: VizIssue[] } {
  if (typeof data !== 'object' || data === null || Array.isArray(data) || !('entrance' in data)) {
    return { rest: data, issues: [] };
  }
  const { entrance, ...rest } = data as Record<string, unknown>;
  const checked = entranceSlot.safeParse(entrance);
  const issues = checked.success
    ? []
    : slotIssues(checked.error).map((issue) => ({ ...issue, path: 'data.entrance' }));
  return { rest, issues };
}

function actionTargetsOf<D>(spec: TemplateSpec<D>): Pick<VisualTemplate, 'actionTargets'> {
  const { actionTargets } = spec;
  if (actionTargets === undefined) return {};
  return {
    actionTargets(data) {
      const parsed = spec.slots.safeParse(splitEntrance(data).rest);
      return parsed.success ? actionTargets(parsed.data) : undefined;
    },
  };
}

function anchorChecksOf<D>(spec: TemplateSpec<D>): Pick<VisualTemplate, 'anchorChecks'> {
  const { anchorChecks } = spec;
  if (anchorChecks === undefined) return {};
  return {
    anchorChecks(data, anchor) {
      const parsed = spec.slots.safeParse(splitEntrance(data).rest);
      return parsed.success ? anchorChecks(parsed.data, anchor) : [];
    },
  };
}

/** Wraps a typed template spec as a registrable template. */
export function defineTemplate<D>(spec: TemplateSpec<D>): VisualTemplate {
  return {
    id: spec.id,
    summary: spec.summary,
    layouts: spec.layouts,
    slots: spec.slots,
    example: spec.example,
    ...(spec.stage === true ? { stage: true } : {}),
    ...actionTargetsOf(spec),
    ...anchorChecksOf(spec),
    validate(data) {
      const { rest, issues } = splitEntrance(data);
      const parsed = spec.slots.safeParse(rest);
      if (!parsed.success) return [...issues, ...slotIssues(parsed.error)];
      return [...issues, ...(spec.check?.(parsed.data) ?? [])];
    },
    frame(data, ctx) {
      const parsed = spec.slots.safeParse(splitEntrance(data).rest);
      return parsed.success ? spec.frame(parsed.data, ctx) : [];
    },
  };
}
