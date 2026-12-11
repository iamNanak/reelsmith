import * as edit from '@reelsmith/edit';
import type { EditStep } from '@reelsmith/edit';
import {
  BrollItemSchema,
  StageSchema,
  CameraMoveSchema,
  CaptionTranslationSchema,
  CaptionTweaksSchema,
  CanvasSchema,
  CutSchema,
  formatPath,
  GradeSchema,
  IdSchema,
  MusicSchema,
  SfxSchema,
  TimeRangeSchema,
  VisualSchema,
  WordIndexSchema,
  err,
  ok,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { z } from 'zod';
import { MOTION_INTENSITIES } from './auto-motion-profile.js';

const id = z.object({ id: IdSchema });

/** B-roll paths arrive as the user typed them (`~/…`, `file://…`); expandRevisionPaths fixes them. */
const typedPaths = {
  path: z.string().min(1),
  extraPaths: z.array(z.string().min(1)).min(1).max(11).optional(),
};
const BrollInputSchema = BrollItemSchema.extend(typedPaths);
const BrollChangesSchema = BrollItemSchema.omit({ id: true }).extend(typedPaths).partial();
const word = z.object({ word: WordIndexSchema });

/**
 * The edits revise accepts: one per @reelsmith/edit command, written by the agent from the
 * user's plain words ("cut the bit about my cat" → remove/add cuts). Objects use the plan's
 * own shapes (a cut, a visual, a camera move, a sound effect, music, a grade).
 */
const RevisionCommandSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add_cut'), cut: CutSchema }),
  id.extend({ op: z.literal('remove_cut') }),
  id.extend({ op: z.literal('retime_cut'), range: TimeRangeSchema }),
  z.object({ op: z.literal('set_captions_enabled'), enabled: z.boolean() }),
  word.extend({ op: z.literal('set_caption_emphasis'), emphasized: z.boolean() }),
  word.extend({ op: z.literal('set_caption_override'), text: z.string().min(1) }),
  word.extend({ op: z.literal('clear_caption_override') }),
  z.object({
    op: z.literal('set_caption_replace'),
    from: z.string().min(1),
    to: z.string().min(1),
  }),
  z.object({ op: z.literal('clear_caption_replace'), from: z.string().min(1) }),
  z.object({ op: z.literal('set_caption_preset'), preset: IdSchema }),
  z.object({ op: z.literal('set_caption_tweaks'), tweaks: CaptionTweaksSchema }),
  z.object({ op: z.literal('clear_caption_tweaks') }),
  CaptionTranslationSchema.extend({ op: z.literal('set_caption_translations') }),
  z.object({
    op: z.literal('set_caption_translation'),
    startWord: WordIndexSchema,
    endWord: WordIndexSchema,
    text: z.string().min(1),
    lang: z.string().min(2).optional(),
  }),
  z.object({ op: z.literal('clear_caption_translation'), startWord: WordIndexSchema }),
  z.object({ op: z.literal('clear_caption_translations') }),
  z.object({ op: z.literal('set_caption_translation_show'), show: z.boolean() }),
  id.extend({
    op: z.literal('swap_style'),
    slots: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({ op: z.literal('set_style_slot'), slot: z.string().min(1), value: z.unknown() }),
  z.object({ op: z.literal('clear_style_slot'), slot: z.string().min(1) }),
  z.object({ op: z.literal('add_visual'), visual: VisualSchema }),
  id.extend({ op: z.literal('remove_visual') }),
  id.extend({ op: z.literal('update_visual'), changes: VisualSchema.omit({ id: true }).partial() }),
  z.object({ op: z.literal('add_broll'), broll: BrollInputSchema }),
  id.extend({ op: z.literal('remove_broll') }),
  id.extend({ op: z.literal('update_broll'), changes: BrollChangesSchema }),
  z.object({ op: z.literal('add_stage'), stage: StageSchema }),
  id.extend({ op: z.literal('remove_stage') }),
  z.object({ op: z.literal('add_camera_move'), move: CameraMoveSchema }),
  id.extend({ op: z.literal('remove_camera_move') }),
  z.object({ op: z.literal('set_music'), music: MusicSchema }),
  z.object({ op: z.literal('clear_music') }),
  z.object({ op: z.literal('add_sfx'), sfx: SfxSchema }),
  id.extend({ op: z.literal('remove_sfx') }),
  z.object({ op: z.literal('set_grade'), grade: GradeSchema }),
  z.object({ op: z.literal('clear_grade') }),
  z.object({ op: z.literal('set_canvases'), canvases: z.array(CanvasSchema).min(1) }),
  z.object({
    op: z.literal('auto_motion'),
    intensity: z.enum(MOTION_INTENSITIES).default('normal'),
  }),
]);

export type RevisionCommand = z.infer<typeof RevisionCommandSchema>;

export const REVISION_OPS = RevisionCommandSchema.options.map((option) => option.shape.op.value);

/** Checks the agent's commands; every problem comes back with its path (`commands[1].cut`). */
export function parseRevisionCommands(
  raw: readonly unknown[],
): Result<RevisionCommand[], PlanIssue[]> {
  const parsed = z.array(RevisionCommandSchema).safeParse(raw);
  if (parsed.success) {
    return ok(parsed.data);
  }
  return err(
    parsed.error.issues.map((issue) => ({
      severity: 'error',
      code: 'INVALID_COMMAND',
      path: formatPath(['commands', ...issue.path]),
      message: issue.message,
      hint: `Each command needs an "op" (${REVISION_OPS.join(', ')}) and that op's fields.`,
    })),
  );
}

/** auto_motion needs the analysis and the sound list, so revise-plan builds its step. */
type PlainCommand = Exclude<RevisionCommand, { op: 'auto_motion' }>;
type Op = PlainCommand['op'];
type StepFor<K extends Op> = (command: Extract<PlainCommand, { op: K }>) => EditStep;

const STEPS: { readonly [K in Op]: StepFor<K> } = {
  add_cut: (c) => (plan) => edit.addCut(plan, { cut: c.cut }),
  remove_cut: (c) => (plan) => edit.removeCut(plan, { id: c.id }),
  retime_cut: (c) => (plan) => edit.retimeCut(plan, { id: c.id, range: c.range }),
  set_caption_preset: (c) => (plan) => edit.setCaptionPreset(plan, { preset: c.preset }),
  set_caption_tweaks: (c) => (plan) => edit.setCaptionTweaks(plan, { tweaks: c.tweaks }),
  clear_caption_tweaks: () => (plan) => edit.clearCaptionTweaks(plan),
  set_caption_translations: (c) => (plan) =>
    edit.setCaptionTranslations(plan, {
      lang: c.lang,
      segments: c.segments,
      ...(c.show === undefined ? {} : { show: c.show }),
    }),
  set_caption_translation: (c) => (plan) =>
    edit.setCaptionTranslation(plan, {
      startWord: c.startWord,
      endWord: c.endWord,
      text: c.text,
      ...(c.lang === undefined ? {} : { lang: c.lang }),
    }),
  clear_caption_translation: (c) => (plan) =>
    edit.clearCaptionTranslation(plan, { startWord: c.startWord }),
  clear_caption_translations: () => (plan) => edit.clearCaptionTranslations(plan),
  set_caption_translation_show: (c) => (plan) =>
    edit.setCaptionTranslationShow(plan, { show: c.show }),
  set_captions_enabled: (c) => (plan) => edit.setCaptionsEnabled(plan, { enabled: c.enabled }),
  set_caption_emphasis: (c) => (plan) =>
    edit.setCaptionEmphasis(plan, { word: c.word, emphasized: c.emphasized }),
  set_caption_override: (c) => (plan) =>
    edit.setCaptionOverride(plan, { word: c.word, text: c.text }),
  clear_caption_override: (c) => (plan) => edit.clearCaptionOverride(plan, { word: c.word }),
  set_caption_replace: (c) => (plan) => edit.setCaptionReplace(plan, { from: c.from, to: c.to }),
  clear_caption_replace: (c) => (plan) => edit.clearCaptionReplace(plan, { from: c.from }),
  swap_style: (c) => (plan) =>
    edit.swapStyle(plan, c.slots === undefined ? { id: c.id } : { id: c.id, slots: c.slots }),
  set_style_slot: (c) => (plan) => edit.setStyleSlot(plan, { slot: c.slot, value: c.value }),
  clear_style_slot: (c) => (plan) => edit.clearStyleSlot(plan, { slot: c.slot }),
  add_visual: (c) => (plan) => edit.addVisual(plan, { visual: c.visual }),
  remove_visual: (c) => (plan) => edit.removeVisual(plan, { id: c.id }),
  update_visual: (c) => (plan) =>
    edit.updateVisual(plan, { id: c.id, changes: definedOnly(c.changes) }),
  add_broll: (c) => (plan) => edit.addBroll(plan, { broll: c.broll }),
  remove_broll: (c) => (plan) => edit.removeBroll(plan, { id: c.id }),
  update_broll: (c) => (plan) =>
    edit.updateBroll(plan, { id: c.id, changes: definedOnly(c.changes) }),
  add_stage: (c) => (plan) => edit.addStage(plan, { stage: c.stage }),
  remove_stage: (c) => (plan) => edit.removeStage(plan, { id: c.id }),
  add_camera_move: (c) => (plan) => edit.addCameraMove(plan, { move: c.move }),
  remove_camera_move: (c) => (plan) => edit.removeCameraMove(plan, { id: c.id }),
  set_music: (c) => (plan) => edit.setMusic(plan, { music: c.music }),
  clear_music: () => (plan) => edit.clearMusic(plan),
  add_sfx: (c) => (plan) => edit.addSfx(plan, { sfx: c.sfx }),
  remove_sfx: (c) => (plan) => edit.removeSfx(plan, { id: c.id }),
  set_grade: (c) => (plan) => edit.setGrade(plan, { grade: c.grade }),
  clear_grade: () => (plan) => edit.clearGrade(plan),
  set_canvases: (c) => (plan) => edit.setCanvases(plan, { canvases: c.canvases }),
};

/** The @reelsmith/edit step for one command, prepared against whatever plan it is given. */
export function revisionStep(command: RevisionCommand): EditStep {
  if (command.op === 'auto_motion') return () => err([needsAnalysis()]);
  const make = STEPS[command.op] as (command: PlainCommand) => EditStep;
  return make(command);
}

/** revise builds auto_motion with autoMotionStep; reaching here is a wiring mistake. */
function needsAnalysis(): PlanIssue {
  return {
    severity: 'error',
    code: 'INVALID_COMMAND',
    path: 'commands',
    message: 'auto_motion needs the clip analysis; run it through revise.',
    hint: 'Call revise { planId, commands: [{ op: "auto_motion" }] }.',
  };
}

function definedOnly<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, inner]) => inner !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
