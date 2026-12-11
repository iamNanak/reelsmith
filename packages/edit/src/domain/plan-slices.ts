import type { EditPlan, EditPlanInput } from '@reelsmith/schema';

type AudioInput = NonNullable<EditPlanInput['audio']>;

/**
 * The parts of a plan one command can replace. Values are typed as plan input, so a command
 * may leave defaults out; the plan is parsed again after every change, which fills them in.
 */
export interface PlanSlices {
  readonly cuts: NonNullable<EditPlanInput['cuts']>;
  readonly captions: NonNullable<EditPlanInput['captions']>;
  readonly style: EditPlanInput['style'];
  readonly canvases: EditPlanInput['canvases'];
  readonly visuals: EditPlanInput['visuals'];
  readonly camera: EditPlanInput['camera'];
  readonly broll: EditPlanInput['broll'];
  readonly stages: EditPlanInput['stages'];
  readonly grade: EditPlanInput['grade'];
  readonly reframe: EditPlanInput['reframe'];
  readonly music: AudioInput['music'];
  readonly sfx: AudioInput['sfx'];
}

export type SliceKey = keyof PlanSlices;

/** Drops keys set to undefined, so clearing an optional field removes it from the plan. */
function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

type Readers = { readonly [K in SliceKey]: (plan: EditPlan) => PlanSlices[K] };
type Writers = {
  readonly [K in SliceKey]: (plan: EditPlan, value: PlanSlices[K]) => EditPlanInput;
};

const READERS: Readers = {
  cuts: (plan) => plan.cuts,
  captions: (plan) => plan.captions,
  style: (plan) => plan.style,
  canvases: (plan) => plan.canvases,
  visuals: (plan) => plan.visuals,
  camera: (plan) => plan.camera,
  broll: (plan) => plan.broll,
  stages: (plan) => plan.stages,
  grade: (plan) => plan.grade,
  reframe: (plan) => plan.reframe,
  music: (plan) => plan.audio.music,
  sfx: (plan) => plan.audio.sfx,
};

const WRITERS: Writers = {
  cuts: (plan, cuts) => ({ ...plan, cuts }),
  captions: (plan, captions) => ({ ...plan, captions }),
  style: (plan, style) => ({ ...plan, style }),
  canvases: (plan, canvases) => ({ ...plan, canvases }),
  visuals: (plan, visuals) => withoutUndefined({ ...plan, visuals }),
  camera: (plan, camera) => withoutUndefined({ ...plan, camera }),
  broll: (plan, broll) => withoutUndefined({ ...plan, broll }),
  stages: (plan, stages) => withoutUndefined({ ...plan, stages }),
  grade: (plan, grade) => withoutUndefined({ ...plan, grade }),
  reframe: (plan, reframe) => withoutUndefined({ ...plan, reframe }),
  music: (plan, music) => ({ ...plan, audio: withoutUndefined({ ...plan.audio, music }) }),
  sfx: (plan, sfx) => ({ ...plan, audio: withoutUndefined({ ...plan.audio, sfx }) }),
};

export function readSlice<K extends SliceKey>(plan: EditPlan, key: K): PlanSlices[K] {
  return READERS[key](plan);
}

/** A new plan input with one slice replaced (undefined removes an optional one). Pure. */
export function writeSlice<K extends SliceKey>(
  plan: EditPlan,
  key: K,
  value: PlanSlices[K],
): EditPlanInput {
  return WRITERS[key](plan, value);
}
