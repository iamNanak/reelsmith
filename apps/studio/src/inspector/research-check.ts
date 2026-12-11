// Research, step 3: pick a moment on the user's file or a low-res copy, run check_broll_window,
// show the first / mid / last stills with each issue, and pass a moment only on the user's look.
import { toast } from '../actions.js';
import { errorText, mediaUrl } from '../api.js';
import { researchApi } from '../research-api.js';
import { field, h, input } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { checkbox, emptyNote, type InspectorCtx } from './context.js';
import { noteList, refresh, runLong, runRow } from './panel-kit.js';
import { EYES_QUESTIONS, windowArgs, type MomentDraft } from './research-forms.js';
import {
  footageOf,
  stillsOf,
  type RCandidate,
  type RRecord,
  type RWindow,
} from './research-model.js';
import { lookedFor, momentFor, reloadRecord, type ResearchState } from './research-state.js';

const CHECK_KEY = 'research-check';

const VERDICT_WORDS: Readonly<Record<RWindow['verdict'], { text: string; cls: string }>> = {
  pass: { text: 'Passed', cls: 's-ready' },
  'needs-eyes': { text: 'Needs your look', cls: 's-pick' },
  reject: { text: 'Rejected', cls: 's-failed' },
};

async function runCheck(
  ctx: InspectorCtx,
  s: ResearchState,
  req: { key: string; window: Record<string, unknown> },
): Promise<void> {
  const r = s.record;
  if (r === undefined) return;
  const answer = await runLong(ctx.store, {
    key: req.key,
    label: 'Checking the moment',
    work: (signal) => researchApi.check({ researchId: r.id, windows: [req.window] }, signal),
  });
  if (answer === undefined) return;
  if (!answer.ok) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  for (const w of (answer['windows'] ?? []) as RWindow[]) {
    const stills = stillsOf(answer.images, w.id);
    if (stills.length > 0) s.stills.set(w.id, stills);
  }
  await reloadRecord(ctx.store, s);
}

function checkNew(ctx: InspectorCtx, s: ResearchState, c: RCandidate): void {
  const built = windowArgs({ candidate: c.id, beat: c.beat }, momentFor(s, c.id));
  if (!built.ok) toast(ctx.store, built.reason, 'error');
  else void runCheck(ctx, s, { key: `${CHECK_KEY}-${c.id}`, window: built.value });
}

export function checkSection(ctx: InspectorCtx, s: ResearchState): HTMLElement[] {
  const r = s.record;
  if (r === undefined || r.candidates.length === 0)
    return [emptyNote('Log at least one clip first (step 2).')];
  return [
    h('p', {
      class: 'hint',
      text: 'Pick the seconds that prove the beat. The check looks for bars, burned-in text, logos, shot changes and blow-up; then you look at the stills yourself.',
    }),
    ...r.candidates.map((c) => candidateBlock(ctx, s, { r, c })),
  ];
}

function candidateBlock(
  ctx: InspectorCtx,
  s: ResearchState,
  at: { r: RRecord; c: RCandidate },
): HTMLElement {
  const { r, c } = at;
  const path = footageOf(r, c);
  const windows = r.windows.filter((w) => w.candidate === c.id);
  return h('div', { class: 'beat moment' }, [
    h('div', { class: 'beat-head' }, [
      h('span', { class: 'mono', text: `${c.id} → ${c.beat}` }),
      h('span', { text: c.title }),
    ]),
    ...(path === undefined
      ? [emptyNote('Needs a low-res copy first: list it in step 4 and approve it.')]
      : momentPicker(ctx, s, { c, path })),
    ...windows.map((w) => windowBlock(ctx, s, w)),
  ]);
}

// The inspector redraws often; a kept player keeps its place while the user scrubs.
const players = new Map<string, HTMLVideoElement>();

function playerFor(path: string, title: string): HTMLVideoElement {
  let video = players.get(path);
  if (video === undefined) {
    video = h('video', {
      class: 'moment-video',
      src: mediaUrl(path),
      controls: true,
      preload: 'metadata',
      muted: true,
      playsinline: true,
      'aria-label': `Preview of ${title}`,
    });
    players.set(path, video);
  }
  return video;
}

function secondsBox(m: MomentDraft, key: 'inSec' | 'outSec', label: string) {
  const box = input({ type: 'number', min: 0, step: 0.1, value: m[key], inputmode: 'decimal' });
  box.addEventListener('input', () => {
    m[key] = box.value;
  });
  return { box, row: field(label, box) };
}

function momentPicker(
  ctx: InspectorCtx,
  s: ResearchState,
  at: { c: RCandidate; path: string },
): HTMLElement[] {
  const m = momentFor(s, at.c.id);
  const video = playerFor(at.path, at.c.title);
  const start = secondsBox(m, 'inSec', 'Starts at (s)');
  const end = secondsBox(m, 'outSec', 'Ends at (s)');
  const fromPlayer = (key: 'inSec' | 'outSec', box: HTMLInputElement) => () => {
    m[key] = video.currentTime.toFixed(2);
    box.value = m[key];
  };
  const key = `${CHECK_KEY}-${at.c.id}`;
  return [
    video,
    h('div', { class: 'btn-row' }, [
      textButton('Start here', fromPlayer('inSec', start.box)),
      textButton('End here', fromPlayer('outSec', end.box)),
    ]),
    start.row,
    end.row,
    runRow(key) ??
      textButton(
        'Check this moment',
        () => {
          checkNew(ctx, s, at.c);
        },
        'primary',
      ),
  ];
}

function windowBlock(ctx: InspectorCtx, s: ResearchState, w: RWindow): HTMLElement {
  const v = VERDICT_WORDS[w.verdict];
  const stills = s.stills.get(w.id) ?? [];
  const facts = `${w.inSec.toFixed(2)}–${w.outSec.toFixed(2)} s · blown up ${w.scale.toFixed(2)}x`;
  return h('div', { class: 'window', 'aria-label': `Moment ${w.id}` }, [
    h('div', { class: 'beat-head' }, [
      h('span', { class: 'mono', text: `${w.id} · ${facts}` }),
      h('span', { class: `badge ${v.cls}`, text: v.text }),
    ]),
    noteList(w.problems, 'warn'),
    noteList(w.notes),
    stills.length === 0
      ? textButton('Show the stills', () => {
          void runCheck(ctx, s, { key: `${CHECK_KEY}-${w.id}`, window: windowOf(w) });
        })
      : h(
          'div',
          { class: 'contact-sheet stills-3', 'aria-label': 'First, middle and last frame' },
          stills.map((img) =>
            h('figure', {}, [
              h('img', { src: img.src, alt: img.label }),
              h('figcaption', { text: img.label.replace(/^w\d+ /u, '') }),
            ]),
          ),
        ),
    w.verdict === 'needs-eyes' && stills.length > 0 ? eyesForm(ctx, s, w) : null,
  ]);
}

function windowOf(w: RWindow): Record<string, unknown> {
  return { candidate: w.candidate, beat: w.beat, inSec: w.inSec, outSec: w.outSec };
}

function eyesForm(ctx: InspectorCtx, s: ResearchState, w: RWindow): HTMLElement {
  const looked = lookedFor(s, w.id);
  const key = `${CHECK_KEY}-${w.id}`;
  const pass = textButton(
    'Pass with my look',
    () => {
      void runCheck(ctx, s, { key, window: { ...windowOf(w), eyes: { ...looked.eyes } } });
    },
    'primary',
  );
  pass.disabled = !looked.confirmed;
  return h('fieldset', { class: 'eyes' }, [
    h('legend', { text: 'What do you see on the stills? Tick what is true.' }),
    ...EYES_QUESTIONS.map((q) =>
      checkbox(q.label, looked.eyes[q.key], (on) => {
        looked.eyes[q.key] = on;
      }),
    ),
    checkbox('I looked at all three stills myself', looked.confirmed, (on) => {
      looked.confirmed = on;
      refresh(ctx.store);
    }),
    runRow(key) ?? pass,
  ]);
}
