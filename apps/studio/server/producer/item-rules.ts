// What "remove this" and "make this bigger/smaller" mean for each kind of timeline item.
import { ACCENT_SCALES, isAccentKind, type CameraMove, type EditPlan } from '@reelsmith/schema';
import { featuredOf } from '../../src/plan-slots.js';
import { itemIndex, itemKind } from './comment-target.js';
import { edit, none, type AgentAnswer, type CommentTarget } from './edit-agent.port.js';

type Remover = (plan: EditPlan, at: number) => AgentAnswer | undefined;

function byId(op: string, id: string | undefined): AgentAnswer | undefined {
  return id === undefined ? undefined : edit([{ op, id }]);
}

function removeGradeRange(plan: EditPlan, at: number): AgentAnswer | undefined {
  const grade = plan.grade;
  if (grade === undefined) return undefined;
  if (at < 0) return edit([{ op: 'clear_grade' }]);
  const ranges = (grade.ranges ?? []).filter((_, i) => i !== at);
  return edit([{ op: 'set_grade', grade: { ...grade, ranges } }]);
}

const REMOVERS: Readonly<Record<string, Remover>> = {
  cut: (plan, at) => byId('remove_cut', plan.cuts[at]?.id),
  visual: (plan, at) => byId('remove_visual', plan.visuals?.[at]?.id),
  sfx: (plan, at) => byId('remove_sfx', plan.audio.sfx?.[at]?.id),
  camera: (plan, at) => byId('remove_camera_move', plan.camera?.moves[at]?.id),
  featured: (plan, at) => {
    const value = featuredOf(plan).filter((_, i) => i !== at);
    return edit([{ op: 'set_style_slot', slot: 'featured', value }]);
  },
  hook: () => edit([{ op: 'clear_style_slot', slot: 'hook' }]),
  grade: removeGradeRange,
  music: (plan) => (plan.audio.music === undefined ? undefined : edit([{ op: 'clear_music' }])),
};

/** Removes the commented item; undefined when the target is words or an unknown item. */
export function removeItem(plan: EditPlan, target: CommentTarget): AgentAnswer | undefined {
  const kind = itemKind(target);
  if (kind === undefined) return undefined;
  const answer = REMOVERS[kind]?.(plan, itemIndex(target));
  return answer ?? none('I could not find that item in the current plan any more.');
}

function scaleLimits(kind: CameraMove['kind']): { min: number; max: number } {
  return isAccentKind(kind) ? ACCENT_SCALES[kind] : { min: 1.05, max: 2 };
}

/** Bigger/smaller on a camera move changes its zoom; undefined for any other target. */
export function resizeCameraMove(
  plan: EditPlan,
  req: { target: CommentTarget; factor: number },
): AgentAnswer | undefined {
  if (itemKind(req.target) !== 'camera') return undefined;
  const move = plan.camera?.moves[itemIndex(req.target)];
  if (move === undefined) return none('That camera move is gone from the current plan.');
  const limits = scaleLimits(move.kind);
  const step = req.factor > 1 ? 0.04 : -0.04;
  const scale = Math.min(limits.max, Math.max(limits.min, move.scale + step));
  if (scale === move.scale)
    return none(`The zoom is already at its ${step > 0 ? 'largest' : 'smallest'}.`);
  return edit([
    { op: 'remove_camera_move', id: move.id },
    { op: 'add_camera_move', move: { ...move, scale: Math.round(scale * 100) / 100 } },
  ]);
}
