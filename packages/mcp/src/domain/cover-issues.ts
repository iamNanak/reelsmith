import { coverBand } from '@reelsmith/render';
import type { EditPlan, PlanIssue } from '@reelsmith/schema';
import type { HookPresetInfo } from '../ports/catalog.port.js';
import { warn } from './limit-kit.js';

/**
 * The hook card is also the reel's cover (the first frame). A 1:1 grid crop of the 9:16 reel
 * shows only y 420–1500 of 1080×1920, so a cover whose text sits outside that band is cut off,
 * and a long hook is unreadable as a thumbnail. Pure; warnings only. The band comes from render,
 * whose `auto` placement keeps the card inside the same band, so the two never disagree.
 */
export const COVER_MAX_WORDS = 5;
const COVER_BAND = coverBand(1920);
export const COVER_CROP_TOP_PX = COVER_BAND.top;
export const COVER_CROP_BOTTOM_PX = COVER_BAND.bottom;

export interface CoverInput {
  readonly plan: EditPlan;
  readonly hookPresets: readonly HookPresetInfo[];
  readonly defaultPreset?: string;
}

interface Hook {
  readonly text: string;
  readonly position?: string;
  readonly preset?: string;
}

function readHook(plan: EditPlan): Hook | undefined {
  const hook: unknown = plan.style.slots['hook'];
  if (typeof hook !== 'object' || hook === null) return undefined;
  const { text, position, preset } = hook as Record<string, unknown>;
  if (typeof text !== 'string') return undefined;
  return {
    text,
    ...(typeof position === 'string' ? { position } : {}),
    ...(typeof preset === 'string' ? { preset } : {}),
  };
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word !== '').length;
}

function pickPreset(hook: Hook, input: CoverInput): HookPresetInfo | undefined {
  const id = hook.preset ?? input.defaultPreset;
  return input.hookPresets.find((p) => p.id === id) ?? input.hookPresets.find((p) => p.isDefault);
}

/** Positions are block centres: the card spans centre ± lines × step / 2. */
function span(centre: number, lines: number, step: number): { top: number; bottom: number } {
  const half = (lines * step) / 2;
  return { top: centre - half, bottom: centre + half };
}

function inCropNames(preset: HookPresetInfo, lines: number): string[] {
  const step = preset.lineStepPx;
  if (step === undefined) return [];
  return Object.entries(preset.positionY ?? {})
    .filter(([, y]) => {
      const { top, bottom } = span(y, lines, step);
      return top >= COVER_CROP_TOP_PX && bottom <= COVER_CROP_BOTTOM_PX;
    })
    .map(([name]) => name);
}

/** `auto` comes first: render keeps an auto card inside the crop and off the face when it can. */
const AUTO_HINT = 'Use position "auto" (it keeps the card inside the crop and off the face)';

function positionIssue(hook: Hook, preset: HookPresetInfo): PlanIssue[] {
  const y = hook.position === undefined ? undefined : preset.positionY?.[hook.position];
  if (y === undefined || preset.lineStepPx === undefined) return [];
  const lines = hook.text.split('\n').length;
  const { top, bottom } = span(y, lines, preset.lineStepPx);
  if (top >= COVER_CROP_TOP_PX && bottom <= COVER_CROP_BOTTOM_PX) return [];
  const safe = inCropNames(preset, lines);
  return [
    warn(
      { code: 'COVER_OUTSIDE_CROP', path: 'style.slots.hook.position' },
      `Hook position "${hook.position ?? ''}" puts the card at y ${String(top)}–${String(bottom)} px, outside the 1:1 crop (y ${String(COVER_CROP_TOP_PX)}–${String(COVER_CROP_BOTTOM_PX)}) that feed grids use for the cover.`,
      safe.length > 0 ? `${AUTO_HINT}, or one of: ${safe.join(', ')}.` : `${AUTO_HINT}.`,
    ),
  ];
}

export function coverIssues(input: CoverInput): PlanIssue[] {
  const hook = readHook(input.plan);
  if (hook === undefined) return [];
  const issues: PlanIssue[] = [];
  const words = wordCount(hook.text);
  if (words > COVER_MAX_WORDS) {
    issues.push(
      warn(
        { code: 'COVER_TEXT_WORDS', path: 'style.slots.hook.text' },
        `The hook has ${String(words)} words; it is also the reel's cover, and a thumbnail reads best at ${String(COVER_MAX_WORDS)} or fewer.`,
        'Shorten it to 3–5 words that promise the payoff.',
      ),
    );
  }
  const preset = pickPreset(hook, input);
  if (preset !== undefined && input.plan.canvases.includes('9:16')) {
    issues.push(...positionIssue(hook, preset));
  }
  return issues;
}
