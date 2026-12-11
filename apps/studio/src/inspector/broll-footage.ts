// The long videos in the user's B-roll folder, cut into shots: how many each gave, a thumbnail
// per shot, and a swap of the shot a footage visual plays (one update_visual).
import { toast } from '../actions.js';
import { errorText, mediaUrl } from '../api.js';
import { featureApi } from '../feature-api.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { emptyNote, type InspectorCtx } from './context.js';
import {
  fileSummary,
  footageVisuals,
  shotOf,
  swapCommand,
  usableShots,
  type FootageFileView,
  type FootageVisual,
} from './footage-model.js';
import { picturePicker, refresh, runLong, runRow } from './panel-kit.js';

const LOAD_KEY = 'footage-load';

const footage: {
  files?: readonly FootageFileView[];
  pending: readonly string[];
  /** The footage visual whose shot a click swaps. */
  chosen?: string | undefined;
  problem?: string | undefined;
} = { pending: [] };

async function load(ctx: InspectorCtx, lengthMs?: number): Promise<void> {
  const answer = await runLong(ctx.store, {
    key: LOAD_KEY,
    label: 'Finding shots in your footage',
    work: (signal) => featureApi.brollFootage(lengthMs === undefined ? {} : { lengthMs }, signal),
  });
  if (answer === undefined) return;
  footage.problem = answer.ok ? undefined : errorText(answer);
  footage.files = answer.files ?? [];
  footage.pending = answer.pending ?? [];
  refresh(ctx.store);
}

async function swap(ctx: InspectorCtx, visual: FootageVisual, shotId: string): Promise<void> {
  const plan = ctx.state.plan;
  const shot = (footage.files ?? []).flatMap((f) => f.shots).find((s) => s.id === shotId);
  if (plan === undefined || shot === undefined) return;
  const command = swapCommand(plan, { visual, shot });
  if (command === undefined) {
    toast(ctx.store, 'That visual is no longer in the plan.', 'error');
    return;
  }
  await ctx.edit({ commands: [command], description: 'Swap the footage shot' });
}

function visualRow(ctx: InspectorCtx, visual: FootageVisual): HTMLElement {
  const on = visual.id === footage.chosen;
  const button = h('button', {
    type: 'button',
    class: 'kit-name',
    'aria-pressed': String(on),
    text: `“${visual.text}” · ${(visual.lengthMs / 1000).toFixed(1)} s`,
  });
  button.addEventListener('click', () => {
    footage.chosen = on ? undefined : visual.id;
    void load(ctx, on ? undefined : visual.lengthMs);
  });
  return h('li', { class: on ? 'kit-row is-on' : 'kit-row' }, [button]);
}

function fileBlock(
  ctx: InspectorCtx,
  file: FootageFileView,
  chosen: FootageVisual | undefined,
): HTMLElement[] {
  const images = usableShots(file).flatMap((s) =>
    s.thumbnail === undefined ? [] : [{ src: mediaUrl(s.thumbnail), label: s.id }],
  );
  const current = chosen === undefined ? undefined : shotOf(chosen, [file]);
  return [
    h('p', { class: 'hint', text: fileSummary(file) }),
    picturePicker({
      images,
      chosen: current?.id,
      idOf: (img) => img.label,
      onPick: (id) => {
        if (chosen === undefined)
          toast(ctx.store, 'Choose a footage visual below to swap its shot.');
        else void swap(ctx, chosen, id);
      },
    }),
  ];
}

function swapList(ctx: InspectorCtx, visuals: readonly FootageVisual[]): HTMLElement[] {
  if (visuals.length === 0)
    return [emptyNote('No footage in the plan yet: source_broll puts shots on picture beats.')];
  return [
    h('p', { class: 'hint', text: 'Swap a shot: choose a visual, then a thumbnail above.' }),
    h(
      'ul',
      { class: 'kit-list', 'aria-label': 'Footage visuals' },
      visuals.map((v) => visualRow(ctx, v)),
    ),
  ];
}

export function footageSection(ctx: InspectorCtx): HTMLElement[] {
  const running = runRow(LOAD_KEY);
  if (footage.files === undefined)
    return [
      h('p', {
        class: 'hint',
        text: 'Long videos in your folder (a trailer, news) cut into shots.',
      }),
      running ?? textButton('Find shots in my footage', () => void load(ctx)),
    ];
  const files = footage.files;
  const words = ctx.state.analysis?.transcript.words ?? [];
  const visuals = footageVisuals(ctx.state.plan, words, files);
  const chosen = visuals.find((v) => v.id === footage.chosen);
  return [
    ...(footage.problem === undefined ? [] : [emptyNote(footage.problem)]),
    ...(files.length === 0 && footage.problem === undefined
      ? [emptyNote('No videos in the folder yet. Drop MP4 or MOV footage there.')]
      : []),
    ...files.flatMap((file) => fileBlock(ctx, file, chosen)),
    ...footage.pending.map((file) => emptyNote(`${file}: still finding shots…`)),
    ...swapList(ctx, visuals),
    running ?? textButton('Look again', () => void load(ctx, chosen?.lengthMs)),
  ];
}
