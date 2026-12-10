// Canvas: output sizes, reframe, the style (swap) and a learned style profile (clone_style).
import { CanvasSchema, type Canvas, type EditPlan } from '@reelsmith/schema';
import { api } from '../api.js';
import { toast } from '../actions.js';
import { field, h, input, section, select } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { checkbox, one, type InspectorCtx } from './context.js';

export function canvasTab(ctx: InspectorCtx): HTMLElement[] {
  return [canvasSection(ctx), styleSection(ctx), cloneSection(ctx)];
}

function canvasBoxes(ctx: InspectorCtx): { boxes: HTMLElement[]; apply: () => void } {
  const chosen = new Set<Canvas>(ctx.state.plan?.canvases ?? ['9:16']);
  const boxes = CanvasSchema.options.map((c) =>
    checkbox(c, chosen.has(c), (on) => {
      if (on) chosen.add(c);
      else chosen.delete(c);
    }),
  );
  const apply = () => {
    if (chosen.size === 0) return;
    const canvases = CanvasSchema.options.filter((c) => chosen.has(c));
    void ctx.edit(one('set_canvases', { canvases }, `Canvases ${canvases.join(', ')}`));
  };
  return { boxes, apply };
}

function reframeSelect(ctx: InspectorCtx): HTMLSelectElement {
  const options = [
    { value: 'face', label: 'Follow the face' },
    { value: 'center', label: 'Fixed centre crop' },
  ];
  const reframe = select(options, ctx.state.plan?.reframe ?? 'face');
  reframe.addEventListener('change', () => {
    const value = reframe.value === 'center' ? 'center' : 'face';
    void ctx.replace((p) => ({ ...p, reframe: value }), `Reframe: ${value}`);
  });
  return reframe;
}

function canvasSection(ctx: InspectorCtx): HTMLElement {
  const { boxes, apply } = canvasBoxes(ctx);
  const rendered = (ctx.state.plan?.canvases ?? ['9:16']).map((c) => ({ value: c, label: c }));
  const preview = select(rendered, ctx.state.previewCanvas);
  preview.addEventListener('change', () => {
    ctx.store.set({ previewCanvas: preview.value as Canvas });
  });
  return section('Canvases', [
    h('div', { class: 'check-grid' }, boxes),
    textButton('Apply canvases', apply, 'primary'),
    field('Preview', preview, 'Which rendered canvas the player shows.'),
    field(
      'Reframe',
      reframeSelect(ctx),
      'Saved with plan_edit (no revise op): undo history restarts here.',
    ),
  ]);
}

/** The plan with style.profileId set, or removed when `profileId` is empty. */
function withProfile(plan: EditPlan, profileId: string): EditPlan {
  const style = { id: plan.style.id, slots: plan.style.slots };
  return { ...plan, style: profileId === '' ? style : { ...style, profileId } };
}

function styleSection(ctx: InspectorCtx): HTMLElement {
  const styles = ctx.state.assets?.styles ?? [];
  const plan = ctx.state.plan;
  const style = select(
    styles.map((s) => ({ value: s.id, label: s.title })),
    plan?.style.id,
  );
  const profiles = ctx.state.assets?.profiles ?? [];
  const profile = select(
    [{ value: '', label: 'None' }, ...profiles.map((p) => ({ value: p, label: p }))],
    plan?.style.profileId ?? '',
  );
  profile.addEventListener('change', () => {
    const label = profile.value === '' ? 'No style profile' : `Style profile ${profile.value}`;
    void ctx.replace((p) => withProfile(p, profile.value), label);
  });
  return section('Style', [
    field('Style', style),
    textButton('Swap style (keeps slots)', () => {
      if (style.value !== plan?.style.id)
        void ctx.edit(one('swap_style', { id: style.value }, `Swap style to ${style.value}`));
    }),
    field('Style profile', profile, 'From clone_style; saved with plan_edit.'),
  ]);
}

function cloneSection(ctx: InspectorCtx): HTMLElement {
  const files = h('textarea', {
    class: 'input code',
    rows: 3,
    placeholder: '3–5 absolute paths of a creator’s reels, one per line',
    'aria-label': 'Reel paths',
  });
  const name = input({ placeholder: 'Name, e.g. Ali’s reels' });
  const run = async () => {
    const paths = files.value
      .split('\n')
      .map((p) => p.trim())
      .filter((p) => p !== '');
    if (paths.length === 0 || name.value.trim() === '') return;
    ctx.store.set({ busy: 'Learning the style' });
    const answer = await api.cloneStyle({ files: paths, name: name.value.trim() });
    ctx.store.set({ assets: await api.assets(), busy: undefined });
    toast(
      ctx.store,
      answer.ok
        ? 'Style learned (it may still be running: check the profile list again soon)'
        : (answer.text ?? 'clone_style failed'),
      answer.ok ? 'info' : 'error',
    );
  };
  return section('Learn a style (clone_style)', [
    field('Reels', files),
    field('Name', name),
    textButton('Learn style', () => void run()),
  ]);
}
