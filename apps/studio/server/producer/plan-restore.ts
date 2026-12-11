// The revise commands that turn the current plan back into an earlier one, so restoring a named
// version is a new undoable step instead of a jump that loses history. Parts no revise op can set
// (the style profile, reframe, removing a caption preset) are listed, never silently dropped.
import type { EditPlan } from '@reelsmith/schema';
import type { Command } from './edit-agent.port.js';

export interface RestorePlan {
  readonly commands: Command[];
  readonly unrestorable: string[];
}

/** JSON with sorted keys, so equal plans compare equal whatever order their keys were written. */
export function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

const same = (a: unknown, b: unknown) => stable(a) === stable(b);

interface Keyed {
  readonly id: string;
}

/** Removes what changed or went, then adds what is new or changed. */
function byId<T extends Keyed>(
  lists: { from: readonly T[]; to: readonly T[] },
  ops: { remove: string; add: (item: T) => Command },
): Command[] {
  const removes = lists.from
    .filter((a) => !lists.to.some((b) => same(a, b)))
    .map((a): Command => ({ op: ops.remove, id: a.id }));
  const adds = lists.to.filter((b) => !lists.from.some((a) => same(a, b))).map(ops.add);
  return [...removes, ...adds];
}

function emphasis(from: EditPlan, to: EditPlan): Command[] {
  const now = new Set(from.captions.emphasis);
  const want = new Set(to.captions.emphasis);
  return [
    ...[...now]
      .filter((w) => !want.has(w))
      .map((word) => ({ op: 'set_caption_emphasis', word, emphasized: false })),
    ...[...want]
      .filter((w) => !now.has(w))
      .map((word) => ({ op: 'set_caption_emphasis', word, emphasized: true })),
  ];
}

function overrides(from: EditPlan, to: EditPlan): Command[] {
  const target = to.captions.overrides;
  const cleared = from.captions.overrides
    .filter((o) => !target.some((t) => t.word === o.word))
    .map((o): Command => ({ op: 'clear_caption_override', word: o.word }));
  const set = target
    .filter((t) => !from.captions.overrides.some((o) => same(o, t)))
    .map((t): Command => ({ op: 'set_caption_override', word: t.word, text: t.text }));
  return [...cleared, ...set];
}

function replaces(from: EditPlan, to: EditPlan): Command[] {
  const target = to.captions.replace;
  const cleared = from.captions.replace
    .filter((r) => !target.some((t) => t.from === r.from))
    .map((r): Command => ({ op: 'clear_caption_replace', from: r.from }));
  const set = target
    .filter((t) => !from.captions.replace.some((r) => same(r, t)))
    .map((t): Command => ({ op: 'set_caption_replace', from: t.from, to: t.to }));
  return [...cleared, ...set];
}

function captionLook(from: EditPlan, to: EditPlan, out: RestorePlan): void {
  const [a, b] = [from.captions, to.captions];
  if (a.enabled !== b.enabled)
    out.commands.push({ op: 'set_captions_enabled', enabled: b.enabled });
  if (a.preset !== b.preset) {
    if (b.preset === undefined) out.unrestorable.push('caption preset (no op removes one)');
    else out.commands.push({ op: 'set_caption_preset', preset: b.preset });
  }
  if (!same(a.tweaks, b.tweaks)) {
    if (a.tweaks !== undefined) out.commands.push({ op: 'clear_caption_tweaks' });
    if (b.tweaks !== undefined) out.commands.push({ op: 'set_caption_tweaks', tweaks: b.tweaks });
  }
  if (!same(a.translation, b.translation)) {
    out.commands.push(
      b.translation === undefined
        ? { op: 'clear_caption_translations' }
        : { op: 'set_caption_translations', ...b.translation },
    );
  }
}

function styleAndLook(from: EditPlan, to: EditPlan, out: RestorePlan): void {
  if (from.style.id !== to.style.id || !same(from.style.slots, to.style.slots)) {
    out.commands.push({ op: 'swap_style', id: to.style.id, slots: to.style.slots });
  }
  if (from.style.profileId !== to.style.profileId) out.unrestorable.push('style profile');
  if (from.reframe !== to.reframe) out.unrestorable.push('reframe');
  if (!same(from.grade, to.grade)) {
    out.commands.push(
      to.grade === undefined
        ? { op: 'clear_grade' }
        : { op: 'set_grade', grade: { ...to.grade, ranges: to.grade.ranges ?? [] } },
    );
  }
  if (!same(from.canvases, to.canvases))
    out.commands.push({ op: 'set_canvases', canvases: to.canvases });
}

function audio(from: EditPlan, to: EditPlan): Command[] {
  const music = to.audio.music;
  const musicOps: Command[] = same(from.audio.music, music)
    ? []
    : [music === undefined ? { op: 'clear_music' } : { op: 'set_music', music }];
  const sfx = byId(
    { from: from.audio.sfx ?? [], to: to.audio.sfx ?? [] },
    { remove: 'remove_sfx', add: (s) => ({ op: 'add_sfx', sfx: s }) },
  );
  return [...musicOps, ...sfx];
}

export function restoreCommands(from: EditPlan, to: EditPlan): RestorePlan {
  const out: RestorePlan = { commands: [], unrestorable: [] };
  out.commands.push(
    ...byId(
      { from: from.cuts, to: to.cuts },
      { remove: 'remove_cut', add: (cut) => ({ op: 'add_cut', cut }) },
    ),
    ...emphasis(from, to),
    ...overrides(from, to),
    ...replaces(from, to),
  );
  captionLook(from, to, out);
  styleAndLook(from, to, out);
  out.commands.push(
    ...byId(
      { from: from.visuals ?? [], to: to.visuals ?? [] },
      { remove: 'remove_visual', add: (visual) => ({ op: 'add_visual', visual }) },
    ),
    ...byId(
      { from: from.camera?.moves ?? [], to: to.camera?.moves ?? [] },
      { remove: 'remove_camera_move', add: (move) => ({ op: 'add_camera_move', move }) },
    ),
    ...audio(from, to),
  );
  return out;
}
