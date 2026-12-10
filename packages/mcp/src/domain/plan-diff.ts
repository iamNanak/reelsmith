import type { EditPlan } from '@reelsmith/schema';

interface WithId {
  readonly id: string;
}

/**
 * What changed between two plans, one short line per changed part, for the agent to read back
 * to the user ("cuts: +cut-4, −cut-2"). Lists of items with ids report added, removed and
 * changed ids; everything else reports old → new.
 */
export function planDiff(before: EditPlan, after: EditPlan): string[] {
  const lines = [
    listLine('cuts', before.cuts, after.cuts),
    captionsLine(before, after),
    ...styleLines(before, after),
    valueLine('canvases', before.canvases.join(', '), after.canvases.join(', ')),
    ...LISTS.map(([name, read]) => listLine(name, read(before), read(after))),
    valueLine('grade', gradeText(before), gradeText(after)),
    valueLine('music', musicText(before), musicText(after)),
    valueLine('reframe', reframeText(before), reframeText(after)),
  ];
  const changed = lines.filter((line): line is string => line !== undefined);
  return changed.length === 0 ? ['no change'] : changed;
}

const LISTS: readonly [string, (plan: EditPlan) => readonly WithId[]][] = [
  ['visuals', (plan) => plan.visuals ?? []],
  ['broll', (plan) => plan.broll ?? []],
  ['camera moves', (plan) => plan.camera?.moves ?? []],
  ['sound effects', (plan) => plan.audio.sfx ?? []],
];

function musicText(plan: EditPlan): string {
  return plan.audio.music?.trackId ?? 'none';
}

/** An absent `reframe` means `face` (schema EditPlan.reframe; encode's resolveReframe). */
function reframeText(plan: EditPlan): string {
  return plan.reframe ?? 'face (default)';
}

function listLine(
  name: string,
  before: readonly WithId[],
  after: readonly WithId[],
): string | undefined {
  const old = new Map(before.map((item) => [item.id, JSON.stringify(item)]));
  const now = new Map(after.map((item) => [item.id, JSON.stringify(item)]));
  const added = [...now.keys()].filter((id) => !old.has(id)).map((id) => `+${id}`);
  const removed = [...old.keys()].filter((id) => !now.has(id)).map((id) => `−${id}`);
  const changed = [...now.keys()]
    .filter((id) => old.has(id) && old.get(id) !== now.get(id))
    .map((id) => `~${id}`);
  const parts = [...added, ...removed, ...changed];
  if (parts.length === 0) {
    return undefined;
  }
  return `${name}: ${parts.join(', ')} (now ${String(after.length)})`;
}

function valueLine(name: string, before: string, after: string): string | undefined {
  return before === after ? undefined : `${name}: ${before} → ${after}`;
}

const SHOWN_RULES = 5;

function dictionaryPart(rules: EditPlan['captions']['replace']): string {
  if (rules.length === 0) return 'dictionary emptied';
  const shown = rules.slice(0, SHOWN_RULES).map((rule) => `"${rule.from}" → "${rule.to}"`);
  const more = rules.length > SHOWN_RULES ? ` and ${String(rules.length - SHOWN_RULES)} more` : '';
  return `dictionary ${shown.join(', ')}${more}`;
}

type Translation = EditPlan['captions']['translation'];

function translationPart(before: Translation, translation: Translation): string | undefined {
  if (sameJson(before, translation)) return undefined;
  if (translation === undefined) return 'translation removed';
  const count = translation.segments.length;
  const segments = `${String(count)} segment${count === 1 ? '' : 's'}`;
  const fileOnly = translation.show === false ? ', subtitle file only' : '';
  return `translation ${translation.lang}, ${segments}${fileOnly}`;
}

function captionsLine(before: EditPlan, after: EditPlan): string | undefined {
  const a = before.captions;
  const b = after.captions;
  const parts = [
    a.enabled === b.enabled ? undefined : `turned ${b.enabled ? 'on' : 'off'}`,
    sameJson(a.emphasis, b.emphasis) ? undefined : `emphasis on words [${b.emphasis.join(', ')}]`,
    sameJson(a.overrides, b.overrides) ? undefined : `${String(b.overrides.length)} text overrides`,
    sameJson(a.replace, b.replace) ? undefined : dictionaryPart(b.replace),
    a.preset === b.preset ? undefined : `preset ${b.preset ?? 'default'}`,
    sameJson(a.tweaks, b.tweaks) ? undefined : 'tweaks changed',
    translationPart(a.translation, b.translation),
  ].filter((part): part is string => part !== undefined);
  return parts.length === 0 ? undefined : `captions: ${parts.join('; ')}`;
}

function styleLines(before: EditPlan, after: EditPlan): (string | undefined)[] {
  const a = before.style;
  const b = after.style;
  const keys = [...new Set([...Object.keys(a.slots), ...Object.keys(b.slots)])].sort();
  const slots = keys.filter((key) => !sameJson(a.slots[key], b.slots[key]));
  return [
    valueLine('style', a.id, b.id),
    slots.length === 0 ? undefined : `style slots changed: ${slots.join(', ')}`,
    valueLine('style profile', a.profileId ?? 'none', b.profileId ?? 'none'),
  ];
}

const percent = (strength: number): string => `${String(Math.round(strength * 100))}%`;

function gradeText(plan: EditPlan): string {
  const grade = plan.grade;
  if (grade === undefined) return 'none';
  const ranges = (grade.ranges ?? []).map(
    ({ anchor, lutId, strength }) =>
      `${lutId} at ${percent(strength)} on words ${String(anchor.startWord)}–${String(anchor.endWord)}`,
  );
  return [`${grade.lutId} at ${percent(grade.strength)}`, ...ranges].join('; ');
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
