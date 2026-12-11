// B-roll director, last step: check_broll's results (covers opaque, overlays off the face,
// rhythm) and, after a render of this plan, its contact sheet.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import { featureApi } from '../feature-api.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { emptyNote, type InspectorCtx } from './context.js';
import { directorFor, type CheckResult } from './broll-state.js';
import { noteList, refresh, runLong, runRow, secs } from './panel-kit.js';

const KEY = 'broll-check';

async function check(ctx: InspectorCtx): Promise<void> {
  const { planId, render, analysis } = ctx.store.get();
  if (planId === undefined || analysis === undefined) return;
  const jobId = render.status === 'done' && render.planId === planId ? render.jobId : undefined;
  const answer = await runLong(ctx.store, {
    key: KEY,
    label: jobId === undefined ? 'Checking the B-roll' : 'Checking and grabbing frames',
    work: () => featureApi.brollCheck({ planId, ...(jobId === undefined ? {} : { jobId }) }),
  });
  if (answer === undefined) return;
  if (!answer.ok) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  directorFor(analysis.id).check = {
    issues: (answer['issues'] as CheckResult['issues'] | undefined) ?? [],
    scenes: (answer['scenes'] as CheckResult['scenes'] | undefined) ?? [],
    images: answer.images,
    forPlan: planId,
  };
  refresh(ctx.store);
}

export function checkSection(ctx: InspectorCtx): HTMLElement[] {
  const s = directorFor(ctx.state.analysis?.id ?? '');
  const result = s.check;
  const rendered =
    ctx.state.render.status === 'done' && ctx.state.render.planId === ctx.state.planId;
  return [
    h('p', {
      class: 'hint',
      text: rendered
        ? 'Checks the placed B-roll and adds a contact sheet from the last render.'
        : 'Checks the placed B-roll. Render first to also get a contact sheet (one frame a second).',
    }),
    runRow(KEY) ?? textButton('Check B-roll', () => void check(ctx)),
    ...(result === undefined ? [] : resultParts(ctx, result)),
  ];
}

function resultParts(ctx: InspectorCtx, r: CheckResult): HTMLElement[] {
  const stale = r.forPlan !== ctx.state.planId;
  const issues = r.issues.map((i) => `${i.severity === 'error' ? 'Fix' : 'Note'}: ${i.message}`);
  return [
    stale ? emptyNote('The plan changed since this check; check again.') : null,
    issues.length === 0
      ? noteList(['Covers hide the speaker, scene changes sit between words, the rhythm holds.'])
      : noteList(issues, 'warn'),
    r.scenes.length === 0
      ? null
      : h(
          'ol',
          { class: 'scene-list', 'aria-label': 'Timeline of scenes' },
          r.scenes.map((sc) =>
            h('li', {}, [
              h('span', { class: 'mono', text: `${secs(sc.fromMs)}–${secs(sc.toMs)}` }),
              h('span', { class: `badge t-${sc.kind}`, text: sc.kind }),
              h('span', { text: sc.label }),
            ]),
          ),
        ),
    r.images.length === 0
      ? null
      : h(
          'div',
          { class: 'contact-sheet', 'aria-label': 'Contact sheet' },
          r.images.map((img) =>
            h('figure', {}, [
              h('img', { src: img.src, alt: img.label, loading: 'lazy' }),
              h('figcaption', { text: img.label }),
            ]),
          ),
        ),
  ].filter((n): n is HTMLElement => n !== null);
}
