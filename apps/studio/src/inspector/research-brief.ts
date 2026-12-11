// Research, step 1: research_broll on the open clip, then the beats (what must be on screen) and
// the searches in the method's order, each with a copyable query and a link that opens the site.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import { researchApi } from '../research-api.js';
import { field, h, input } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import type { InspectorCtx } from './context.js';
import { runLong, runRow, secs } from './panel-kit.js';
import {
  mustShowLines,
  ROLE_WORDS,
  searchUrl,
  tasksInOrder,
  TIERS,
  type RBeat,
  type RRecord,
  type RTask,
} from './research-model.js';
import { rememberId } from './research-memory.js';
import { reloadRecord, type ResearchState } from './research-state.js';

const BRIEF_KEY = 'research-brief';

const SITE_WORDS: Readonly<Partial<Record<RTask['platform'], string>>> = {
  x: 'X',
  youtube: 'YouTube',
  reddit: 'Reddit',
  news: 'Google News',
};

async function start(ctx: InspectorCtx, s: ResearchState): Promise<void> {
  const { analysis, planId } = ctx.store.get();
  const topic = s.topic.trim();
  if (analysis === undefined) return;
  if (topic.length < 2) {
    toast(ctx.store, 'Say in a few words what the reel is about first.', 'error');
    return;
  }
  const subjects = s.subjects
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '')
    .slice(0, 6);
  const answer = await runLong(ctx.store, {
    key: BRIEF_KEY,
    label: 'Reading the clip for beats',
    work: () =>
      researchApi.start({
        analysisId: analysis.id,
        ...(planId === undefined ? {} : { planId }),
        topic,
        subjects,
      }),
  });
  if (answer === undefined) return;
  if (!answer.ok) toast(ctx.store, errorText(answer), 'error');
  else {
    rememberId(analysis.id, answer['researchId']);
    await reloadRecord(ctx.store, s);
  }
}

function textField(req: { label: string; value: string; hint: string; set: (v: string) => void }) {
  const box = input({ value: req.value, autocomplete: 'off' });
  box.addEventListener('input', () => {
    req.set(box.value);
  });
  return field(req.label, box, req.hint);
}

export function briefSection(ctx: InspectorCtx, s: ResearchState): HTMLElement[] {
  const r = s.record;
  return [
    h('p', {
      class: 'hint',
      text: 'Finds what each line of the clip must show, then lists the searches to run, in order. You run them in your browser; nothing is searched for you.',
    }),
    textField({
      label: 'What is the reel about?',
      value: s.topic,
      hint: 'A few words, e.g. “AI-made feature film”.',
      set: (v) => (s.topic = v),
    }),
    textField({
      label: 'Names in it',
      value: s.subjects,
      hint: 'Products, companies or works, separated by commas (optional).',
      set: (v) => (s.subjects = v),
    }),
    runRow(BRIEF_KEY) ??
      textButton(
        r === undefined ? 'Research this clip' : 'Research again',
        () => {
          void start(ctx, s);
        },
        r === undefined ? 'primary' : '',
      ),
    ...(r === undefined ? [] : [beatList(r), taskList(ctx, r)]),
  ];
}

function beatList(r: RRecord): HTMLElement {
  return h('div', {}, [
    h('h4', { class: 'sub-head', text: `Beats (${String(r.beats.length)})` }),
    h(
      'ol',
      { class: 'beat-list', 'aria-label': 'Beats and what they must show' },
      r.beats.map(beatRow),
    ),
  ]);
}

function beatRow(beat: RBeat): HTMLElement {
  return h('li', { class: `beat role-${beat.role}` }, [
    h('div', { class: 'beat-head' }, [
      h('span', { class: 'mono', text: `${beat.id} · ${secs(beat.startMs)}–${secs(beat.endMs)}` }),
      h('span', { class: `badge r-${beat.role}`, text: ROLE_WORDS[beat.role] }),
    ]),
    h('p', { class: 'beat-words', text: `“${beat.text}”` }),
    h('p', { class: 'muted', text: 'Must show:' }),
    h(
      'ul',
      { class: 'must-show' },
      mustShowLines(beat).map((line) => h('li', { text: line })),
    ),
  ]);
}

function taskList(ctx: InspectorCtx, r: RRecord): HTMLElement {
  const tasks = tasksInOrder(r.tasks);
  const groups = TIERS.map((tier, i) => {
    const mine = tasks.filter((t) => t.tier === tier.tier);
    if (mine.length === 0) return null;
    return h('li', { class: 'task-group' }, [
      h('h5', { text: `${String(i + 1)}. ${tier.label}` }),
      h(
        'ul',
        { class: 'task-list' },
        mine.map((t) => taskRow(ctx, t)),
      ),
    ]);
  });
  return h('div', {}, [
    h('h4', { class: 'sub-head', text: 'Searches, in this order' }),
    h('ol', { class: 'task-groups', 'aria-label': 'Searches to run' }, groups),
  ]);
}

function taskRow(ctx: InspectorCtx, task: RTask): HTMLElement {
  const copy = textButton('Copy', () => {
    void navigator.clipboard.writeText(task.query).then(
      () => {
        toast(ctx.store, 'Search copied');
      },
      () => {
        toast(ctx.store, 'Could not copy; select the text instead', 'error');
      },
    );
  });
  copy.setAttribute('aria-label', `Copy search: ${task.query}`);
  const site = SITE_WORDS[task.platform] ?? 'the web';
  const open = h('a', {
    class: 'btn',
    href: searchUrl(task),
    target: '_blank',
    rel: 'noopener noreferrer',
    text: `Open on ${site}`,
    'aria-label': `Open search on ${site} (new tab): ${task.query}`,
  });
  const forBeats = task.beats.length === 0 ? 'whole reel' : task.beats.join(', ');
  return h('li', { class: 'task' }, [
    h('code', { class: 'task-query', text: task.query }),
    h('p', { class: 'hint', text: `${task.lookFor} (for ${forBeats})` }),
    h('div', { class: 'btn-row' }, [copy, open]),
  ]);
}

/** Reads the saved record once per clip, so a return visit picks up where it stopped. */
export function loadOnce(ctx: InspectorCtx, s: ResearchState): void {
  if (s.status === 'idle') void reloadRecord(ctx.store, s);
}
