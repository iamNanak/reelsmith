import { canvasSize, closestKey, type CanvasSize, type VizSpec } from '@reelsmith/schema';
import { appUiIssues, type AppUiMargins } from '../domain/app-ui.js';
import { isBleedPicture } from '../domain/bleed.js';
import type { DisplayItem } from '../domain/display-list.js';
import { ENTRANCE_NAMES } from '../domain/entrances.js';
import { itemBox } from '../domain/item-box.js';
import { stepIssues } from '../domain/step-issues.js';
import { actionsSlot } from '../domain/steps-slot.js';
import { allowedArea, boxContains, layoutOn, type Box } from '../domain/safe-area.js';
import type { VisualTemplate, VizIssue } from '../domain/template.js';
import { DEFAULT_VIZ_FONTS } from '../domain/theme.js';
import { findTemplate, listTemplates } from './templates.js';
import { frameContext, SETTLED } from './frame-context.js';

export interface ValidateVisualOptions {
  /** Frame size to check readability on; 9:16 (the tightest) by default. */
  readonly size?: CanvasSize;
  /** Where captions sit on that frame (render's caption box); the visual must keep clear. */
  readonly captionBox?: Box;
  /**
   * The vertical apps' top bar as a share of the frame (plan_edit passes it on 9:16 only); text
   * of a full-screen or lower-plate visual starting above it gets VISUAL_UNDER_APP_UI (a warning).
   */
  readonly appUi?: AppUiMargins;
}

function unknownTemplate(id: string): VizIssue {
  const known = listTemplates().map((t) => t.id);
  const guess = closestKey(id, known);
  return {
    severity: 'error',
    code: 'UNKNOWN_TEMPLATE',
    path: 'template',
    message: `No visual template "${id}"`,
    hint:
      guess === undefined
        ? `Use one of: ${known.join(', ')}.`
        : `Did you mean "${guess}"? Templates: ${known.join(', ')}.`,
  };
}

function layoutIssue(visual: VizSpec, template: VisualTemplate): VizIssue[] {
  if (template.layouts.includes(visual.layout)) return [];
  return [
    {
      severity: 'error',
      code: 'LAYOUT_NOT_SUPPORTED',
      path: 'layout',
      message: `${template.id} cannot be placed as ${visual.layout}`,
      hint: `Use layout ${template.layouts.map((l) => `"${l}"`).join(' or ')}.`,
    },
  ];
}

function safeAreaIssues(items: readonly DisplayItem[], frame: Frame & Layout): VizIssue[] {
  const { size } = frame;
  const area = allowedArea(frame.layout, size, frame.captionBox);
  const outside = items.some((item) => {
    if (isBleedPicture(item, frame.layout, size)) return false;
    const box = itemBox(item);
    return box !== undefined && !boxContains(area, box);
  });
  if (!outside) return [];
  return [
    {
      severity: 'error',
      code: 'OUTSIDE_SAFE_AREA',
      path: 'data',
      message: `Part of the visual lands outside the safe area of a ${String(size.width)}x${String(size.height)} frame (captions and app buttons sit there)`,
      hint: 'Use shorter text or fewer items, or the full-screen layout.',
    },
  ];
}

interface Layout {
  readonly layout: VizSpec['layout'];
}

/** The frame a visual is checked on. */
interface Frame {
  readonly size: CanvasSize;
  readonly captionBox?: Box;
  readonly appUi?: AppUiMargins;
}

function readabilityIssues(visual: VizSpec, template: VisualTemplate, frame: Frame): VizIssue[] {
  const issues = new Map<string, VizIssue>();
  const report = (issue: VizIssue): void => {
    issues.set(`${issue.code} ${issue.path}`, issue);
  };
  const { appUi, ...drawn } = frame;
  const request = { visual, theme: { id: visual.theme, fonts: DEFAULT_VIZ_FONTS }, ...drawn };
  const ctx = frameContext({
    request: { ...request, atMs: 0, window: { startMs: 0, endMs: 0 } },
    motion: SETTLED,
    report,
  });
  const items = template.frame(visual.data, ctx);
  const { layout } = visual;
  return [
    ...issues.values(),
    ...safeAreaIssues(items, { ...drawn, layout }),
    ...(appUi === undefined ? [] : appUiIssues(items, { layout, size: frame.size, appUi })),
  ];
}

/**
 * Action checks (anchor, order, and targets when the template names them for this data) for a
 * visual whose `data.actions` parses as actions. Actions that do not parse are skipped here: the
 * template's slot schema reports them as SLOT_INVALID.
 */
export function visualStepChecks(visual: VizSpec): VizIssue[] {
  const data = visual.data as { actions?: unknown } | null | undefined;
  if (data?.actions === undefined) return [];
  const parsed = actionsSlot.safeParse(data.actions);
  if (!parsed.success) return [];
  const targets = findTemplate(visual.template)?.actionTargets?.(visual.data);
  return stepIssues(parsed.data, visual.anchor, targets);
}

/** The template's own checks against the visual's anchor (e.g. scene pieces' words). */
function anchorIssues(visual: VizSpec, template: VisualTemplate): VizIssue[] {
  return template.anchorChecks?.(visual.data, visual.anchor) ?? [];
}

/** A split cuts in hard, so a named entrance on it never plays. */
function splitEntranceIssues(visual: VizSpec): VizIssue[] {
  const data = visual.data as { entrance?: unknown } | null | undefined;
  if (visual.layout !== 'split' || typeof data?.entrance !== 'string') return [];
  if (!(ENTRANCE_NAMES as readonly string[]).includes(data.entrance)) return [];
  return [
    {
      severity: 'warning',
      code: 'ENTRANCE_ON_SPLIT',
      path: 'data.entrance',
      message: `A split cuts in hard, so entrance "${data.entrance}" never plays.`,
      hint: 'Use full-screen or lower-plate to see it, or drop entrance.',
    },
  ];
}

/**
 * Every problem with a visual, written for the agent: unknown template, unsupported layout,
 * data that does not match the slot schema, template rules (one highlight, known places) and
 * readability on the given frame (text at the 4% minimum fits, nothing in the unsafe zones).
 */
export function validateVisual(visual: VizSpec, options: ValidateVisualOptions = {}): VizIssue[] {
  const template = findTemplate(visual.template);
  if (template === undefined) return [unknownTemplate(visual.template)];
  const issues = [
    ...layoutIssue(visual, template),
    ...template.validate(visual.data),
    ...visualStepChecks(visual),
    ...anchorIssues(visual, template),
    ...splitEntranceIssues(visual),
  ];
  if (issues.some((issue) => issue.severity === 'error')) return issues;
  const size = options.size ?? canvasSize('9:16');
  const frame = {
    size,
    ...(options.captionBox === undefined ? {} : { captionBox: options.captionBox }),
    ...(options.appUi === undefined ? {} : { appUi: options.appUi }),
  };
  // A split is checked as the layout really drawn (full-screen on 16:9 or under top captions).
  const drawn = { ...visual, layout: layoutOn(visual.layout, size, options.captionBox) };
  return [...issues, ...readabilityIssues(drawn, template, frame)];
}
