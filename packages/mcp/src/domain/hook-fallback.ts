import * as edit from '@reelsmith/edit';
import type { EditStep } from '@reelsmith/edit';
import type { EditPlan, PlanIssue } from '@reelsmith/schema';
import type { HookPresetInfo } from '../ports/catalog.port.js';

/**
 * The hook card after a style swap (decision 0013). Hook presets belong to a style, so the new
 * style may not have the hook's preset, palette or position. Those fields are dropped, so the
 * new style's defaults apply (preset → its default palette → "auto"), with one
 * HOOK_PRESET_FALLBACK warning. Dropping, not writing the defaults, keeps the plan minimal.
 * Pure.
 */

type Slots = EditPlan['style']['slots'];

interface Dropped {
  readonly field: 'preset' | 'palette' | 'position';
  readonly value: string;
  readonly now: string;
}

export interface HookFallback {
  readonly slots: Slots;
  readonly warnings: readonly PlanIssue[];
}

/**
 * The slots with the hook fitted to the new style's hook presets. Unchanged when there is no
 * hook, or the new style has no hook presets (its slot check then reports the hook, as for any
 * slot the style does not accept).
 */
export function fitHookToStyle(
  slots: Slots,
  style: { readonly id: string; readonly hookPresets: readonly HookPresetInfo[] },
): HookFallback {
  const hook = slots['hook'];
  if (!isRecord(hook) || style.hookPresets.length === 0) return { slots, warnings: [] };
  const dropped = droppedFields(hook, style.hookPresets);
  if (dropped.length === 0) return { slots, warnings: [] };
  const names = new Set<string>(dropped.map((d) => d.field));
  const kept = Object.fromEntries(Object.entries(hook).filter(([key]) => !names.has(key)));
  return { slots: { ...slots, hook: kept }, warnings: [fallbackWarning(style.id, dropped)] };
}

function droppedFields(
  hook: Readonly<Record<string, unknown>>,
  presets: readonly HookPresetInfo[],
): Dropped[] {
  const fallback = presets.find((p) => p.isDefault) ?? presets[0];
  if (fallback === undefined) return [];
  const named = presets.find((p) => p.id === hook['preset']);
  const preset = named ?? fallback;
  const kept = [
    {
      field: 'preset',
      value: hook['preset'],
      known: named === undefined ? [] : [named.id],
      now: fallback.id,
    },
    {
      field: 'palette',
      value: hook['palette'],
      known: [...preset.palettes, 'captions'],
      now: preset.palettes[0],
    },
    {
      field: 'position',
      value: hook['position'],
      known: [...preset.positions, 'auto'],
      now: 'auto',
    },
  ] as const;
  return kept.flatMap(unknownName);
}

/** The field, when it names something the new style lacks (absent fields are fine). */
function unknownName(check: {
  readonly field: Dropped['field'];
  readonly value: unknown;
  readonly known: readonly string[];
  readonly now: string | undefined;
}): Dropped[] {
  const { field, value, known, now } = check;
  if (typeof value !== 'string' || known.includes(value)) return [];
  return [{ field, value, now: now ?? 'the default' }];
}

function fallbackWarning(styleId: string, dropped: readonly Dropped[]): PlanIssue {
  const what = dropped.map((d) => `${d.field} "${d.value}" → "${d.now}"`).join(', ');
  return {
    severity: 'warning',
    code: 'HOOK_PRESET_FALLBACK',
    path: 'style.slots.hook',
    message: `Style "${styleId}" has no hook ${dropped.map((d) => d.field).join(' or ')} by that name, so the hook uses its default: ${what}.`,
    hint: `To pick another, see "${styleId} hook presets" in list_assets and call revise with set_style_slot { slot: "hook", value }; undo brings the old style back.`,
  };
}

/**
 * swap_style as a revise step. When the swap keeps the plan's slots, the hook is fitted to the
 * new style and the warnings go to `warnings`; slots the agent passes are used as given.
 */
export function swapStyleStep(
  command: { readonly id: string; readonly slots?: Slots | undefined },
  hookPresets: readonly HookPresetInfo[],
  warnings: PlanIssue[],
): EditStep {
  return (plan) => {
    if (command.slots !== undefined) {
      return edit.swapStyle(plan, { id: command.id, slots: command.slots });
    }
    const fitted = fitHookToStyle(plan.style.slots, { id: command.id, hookPresets });
    const swapped = edit.swapStyle(plan, { id: command.id, slots: fitted.slots });
    if (swapped.ok) warnings.push(...fitted.warnings);
    return swapped;
  };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
