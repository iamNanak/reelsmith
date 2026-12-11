// B-roll director, step 1: plan_broll's table of beats (time, words, treatment, source, why)
// with approve / skip per beat, and a link or pasted chat for receipt beats.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import { featureApi } from '../feature-api.js';
import { h, input } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { emptyNote, type InspectorCtx } from './context.js';
import {
  defaultDecisions,
  directorFor,
  resetDirector,
  type Beat,
  type Cadence,
  type DirectorPlan,
  type DirectorState,
} from './broll-state.js';
import { more, noteList, refresh, runLong, runRow, secs, segmented } from './panel-kit.js';

const count = (n: number, noun: string) => `${String(n)} ${noun}${n === 1 ? '' : 's'}`;

const CADENCES: readonly { value: Cadence; label: string; hint: string }[] = [
  { value: 'calm', label: 'Calm', hint: 'About a quarter of the reel' },
  { value: 'reel', label: 'Reel', hint: 'Up to 40 %, at most 3 scenes (default)' },
  {
    value: 'dense',
    label: 'Dense',
    hint: 'About half; past the talking-head limits; opens on a split, a picture above you',
  },
  {
    value: 'documentary',
    label: 'Documentary',
    hint: 'Most of the reel: a new picture every 1.5–3 s, the speaker small on white under cards',
  },
];

const ROUTE_WORDS: Readonly<Record<string, string>> = {
  'own-graphic': 'Graphic from your words',
  receipt: 'Real post or headline',
  entity: 'Named person, product or place',
  stock: 'Free CC0 photo',
  'user-folder': 'Your B-roll folder',
};

const TREATMENT_WORDS: Readonly<Record<string, string>> = {
  speaker: 'Speaker',
  overlay: 'Overlay',
  stage: 'Stage',
  split: 'Split',
  cover: 'Cover',
};

export const PLAN_KEY = 'broll-plan';

async function plan(ctx: InspectorCtx, s: DirectorState): Promise<void> {
  const { analysis, planId } = ctx.store.get();
  if (analysis === undefined) return;
  const answer = await runLong(ctx.store, {
    key: PLAN_KEY,
    label: 'Planning B-roll',
    work: () =>
      featureApi.brollPlan({
        analysisId: analysis.id,
        ...(planId === undefined ? {} : { planId }),
        cadence: s.cadence,
      }),
  });
  if (answer === undefined) return;
  if (!answer.ok) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  resetDirector(s);
  s.plan = answer as unknown as DirectorPlan;
  s.decision = defaultDecisions(s.plan);
  refresh(ctx.store);
}

export function planSection(ctx: InspectorCtx): HTMLElement[] {
  const s = directorFor(ctx.state.analysis?.id ?? '');
  const choose = segmented({
    label: 'How much B-roll',
    options: CADENCES,
    value: s.cadence,
    onChange: (value) => {
      s.cadence = value;
      refresh(ctx.store);
    },
  });
  return [
    h('p', {
      class: 'hint',
      text: 'Reelsmith reads the transcript like a director and suggests what to show on each line. Nothing is fetched until you approve.',
    }),
    choose,
    runRow(PLAN_KEY) ??
      textButton(
        s.plan === undefined ? 'Plan B-roll' : 'Plan again',
        () => void plan(ctx, s),
        'primary',
      ),
    ...(s.plan === undefined ? [] : beatTable(ctx, s, s.plan)),
  ];
}

function beatTable(ctx: InspectorCtx, s: DirectorState, p: DirectorPlan): HTMLElement[] {
  const shown = p.beats.filter((b) => b.idea !== undefined);
  const approved = shown.filter((b) => s.decision.get(b.id) === 'approve').length;
  return [
    h('p', {
      class: 'selection-note',
      text: `${count(shown.length, 'idea')}, ${count(p.beats.length - shown.length, 'line')} on you. ${String(approved)} approved.`,
    }),
    noteList(
      p.issues.map((i) => i.message),
      'warn',
    ),
    shown.length === 0
      ? emptyNote('Nothing here can be shown without guessing; the reel stays on you.')
      : h(
          'ol',
          { class: 'beat-list', 'aria-label': 'B-roll beats' },
          shown.map((b) => beatRow(ctx, s, b)),
        ),
  ].filter((n): n is HTMLElement => n !== null);
}

function beatFacts(beat: Beat): HTMLElement {
  const idea = beat.idea;
  return h('dl', { class: 'beat-facts' }, [
    h('dt', { text: 'Shows' }),
    h('dd', { text: idea?.onScreen ?? '' }),
    h('dt', { text: 'Source' }),
    h('dd', { text: ROUTE_WORDS[idea?.route ?? ''] ?? idea?.route ?? '' }),
    h('dt', { text: 'Why' }),
    h('dd', { class: 'muted', text: idea?.why ?? beat.why }),
  ]);
}

function beatToggle(ctx: InspectorCtx, s: DirectorState, beat: Beat): HTMLElement {
  const on = s.decision.get(beat.id) === 'approve';
  return segmented({
    label: `Beat ${beat.id}`,
    options: [
      { value: 'approve', label: 'Use' },
      { value: 'skip', label: 'Skip' },
    ],
    value: on ? 'approve' : 'skip',
    onChange: (value) => {
      s.decision.set(beat.id, value);
      refresh(ctx.store);
    },
  });
}

function beatRow(ctx: InspectorCtx, s: DirectorState, beat: Beat): HTMLElement {
  const idea = beat.idea;
  const on = s.decision.get(beat.id) === 'approve';
  const treatment = idea?.treatment ?? beat.treatment;
  const toggle = beatToggle(ctx, s, beat);
  return h('li', { class: on ? 'beat is-on' : 'beat' }, [
    h('div', { class: 'beat-head' }, [
      h('span', { class: 'mono', text: `${secs(beat.startMs)}–${secs(beat.endMs)}` }),
      h('span', { class: `badge t-${treatment}`, text: TREATMENT_WORDS[treatment] ?? treatment }),
      toggle,
    ]),
    h('p', { class: 'beat-words', text: `“${beat.text}”` }),
    beatFacts(beat),
    idea?.needs === undefined ? null : h('p', { class: 'needs', text: `Needs: ${idea.needs}` }),
    idea?.route === 'receipt' && on ? receiptFields(s, beat) : null,
  ]);
}

/** A receipt is only ever the real post: a public link, or a chat the user pastes. */
function receiptFields(s: DirectorState, beat: Beat): HTMLElement {
  const url = input({
    type: 'url',
    placeholder: 'https://… (news, blog, X, YouTube, Reddit, Threads, LinkedIn)',
    value: s.urls.get(beat.id) ?? '',
    'aria-label': `Link for beat ${beat.id}`,
  });
  url.addEventListener('change', () => {
    s.urls.set(beat.id, url.value);
  });
  const chat = h('textarea', {
    class: 'input',
    rows: 3,
    placeholder: 'Name: what they said (up to 4 lines; names are hidden)',
    'aria-label': `Pasted Discord chat for beat ${beat.id}`,
  });
  chat.value = s.chats.get(beat.id) ?? '';
  chat.addEventListener('change', () => {
    s.chats.set(beat.id, chat.value);
  });
  return h('div', { class: 'receipt-fields' }, [
    url,
    more(`Or paste a Discord chat (${beat.id})`, [chat]),
  ]);
}
