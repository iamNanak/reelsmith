// Research, step 2: log a found clip per beat (a link, or a file from the B-roll folder) with
// log_broll_candidate, then show its flags and how far the log is from the method's goals.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import { featureApi } from '../feature-api.js';
import { researchApi } from '../research-api.js';
import { field, h, input, select } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { checkbox, emptyNote, type InspectorCtx } from './context.js';
import { more, noteList, refresh, runLong, runRow } from './panel-kit.js';
import { candidateArgs, emptyDraft, type CandidateDraft } from './research-forms.js';
import {
  coverage,
  flagWords,
  ROLE_WORDS,
  type RBeat,
  type RCandidate,
  type RRecord,
} from './research-model.js';
import { draftFor, reloadRecord, type ResearchState } from './research-state.js';

const LOG_KEY = 'research-log';
const folder: { dir?: string; files?: { id: string; name: string; video: boolean }[] } = {};

async function loadFolder(ctx: InspectorCtx): Promise<void> {
  try {
    const answer = await featureApi.brollFolder();
    folder.dir = answer.dir;
    folder.files = answer.files.filter((f) => f.video);
  } catch (error) {
    toast(ctx.store, error instanceof Error ? error.message : String(error), 'error');
  }
  refresh(ctx.store);
}

async function log(ctx: InspectorCtx, s: ResearchState, beat: RBeat): Promise<void> {
  const r = s.record;
  if (r === undefined) return;
  const built = candidateArgs(beat.id, draftFor(s, beat.id));
  if (!built.ok) {
    toast(ctx.store, built.reason, 'error');
    return;
  }
  const answer = await runLong(ctx.store, {
    key: `${LOG_KEY}-${beat.id}`,
    label: 'Logging the clip',
    work: () => researchApi.log({ researchId: r.id, candidates: [built.value] }),
  });
  if (answer === undefined) return;
  if (!answer.ok) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  s.drafts.set(beat.id, emptyDraft());
  await reloadRecord(ctx.store, s);
}

export function candidatesSection(ctx: InspectorCtx, s: ResearchState): HTMLElement[] {
  const r = s.record;
  if (r === undefined) return [emptyNote('Research the clip first (step 1).')];
  return [
    coverageNote(r),
    h('p', {
      class: 'hint',
      text: 'Watch what the searches found. For each clip worth using, log it on its beat.',
    }),
    ...r.beats.map((beat) =>
      more(`Log a clip for ${beat.id} · ${ROLE_WORDS[beat.role]}`, beatForm(ctx, s, beat)),
    ),
    loggedList(r),
  ];
}

function coverageNote(r: RRecord): HTMLElement {
  const c = coverage(r);
  const lines = [
    `${String(c.distinct)} of ${String(c.goal)} distinct real clips`,
    c.hookReady
      ? 'The first 5 s have recent real footage that shows the claim'
      : 'The first 5 s still need recent real footage that shows the claim',
    c.claimBeatsWithout.length === 0
      ? 'Every claim beat has footage that proves it'
      : `Claim beats still without proof: ${c.claimBeatsWithout.join(', ')}`,
  ];
  const done = c.distinct >= c.goal && c.hookReady && c.claimBeatsWithout.length === 0;
  return noteList(lines, done ? 'ok' : 'warn') ?? h('span');
}

function bound(
  d: CandidateDraft,
  key: 'url' | 'creator' | 'title' | 'proves' | 'publishedAt' | 'characters',
  attrs: Record<string, string> = {},
) {
  const box = input({ value: d[key], autocomplete: 'off', ...attrs });
  box.addEventListener('input', () => {
    d[key] = box.value;
  });
  return box;
}

function fileChoice(ctx: InspectorCtx, d: CandidateDraft): HTMLElement {
  if (folder.files === undefined)
    return textButton('Pick from my B-roll folder', () => void loadFolder(ctx));
  if (folder.files.length === 0)
    return emptyNote(`No videos in ${folder.dir ?? 'your B-roll folder'} yet.`);
  const options = [
    { value: '', label: 'None: use the link' },
    ...folder.files.map((f) => ({ value: f.id, label: f.name })),
  ];
  const choose = select(options, d.file);
  choose.addEventListener('change', () => {
    d.file = choose.value;
  });
  return field('Or a file from your B-roll folder', choose);
}

function beatForm(ctx: InspectorCtx, s: ResearchState, beat: RBeat): HTMLElement[] {
  const d = draftFor(s, beat.id);
  const key = `${LOG_KEY}-${beat.id}`;
  return [
    h('p', { class: 'beat-words', text: `“${beat.text}”` }),
    field('Link to the clip', bound(d, 'url', { type: 'url', placeholder: 'https://x.com/…' })),
    fileChoice(ctx, d),
    field('Who posted it', bound(d, 'creator', { placeholder: '@handle or channel' })),
    field('Title', bound(d, 'title')),
    field('Why it proves this beat', bound(d, 'proves')),
    field(
      'Posted on',
      bound(d, 'publishedAt', { type: 'date' }),
      'Leave empty if you could not find it.',
    ),
    field(
      'Who or what is on screen',
      bound(d, 'characters'),
      'Names, separated by commas (optional).',
    ),
    checkbox('I watched it, and it shows the claim itself happening', d.showsClaim, (on) => {
      d.showsClaim = on;
    }),
    runRow(key) ?? textButton('Log this clip', () => void log(ctx, s, beat), 'primary'),
  ];
}

function loggedList(r: RRecord): HTMLElement {
  if (r.candidates.length === 0) return emptyNote('No clips logged yet.');
  return h('div', {}, [
    h('h4', { class: 'sub-head', text: `Logged clips (${String(r.candidates.length)})` }),
    h('ol', { class: 'beat-list', 'aria-label': 'Logged clips' }, r.candidates.map(candidateRow)),
  ]);
}

function candidateRow(c: RCandidate): HTMLElement {
  const flags = flagWords(c);
  return h('li', { class: `beat cand use-${c.use}` }, [
    h('div', { class: 'beat-head' }, [
      h('span', { class: 'mono', text: `${c.id} → ${c.beat}` }),
      h('span', {
        class: `badge ${c.use === 'claim' ? 's-ready' : 's-needs'}`,
        text: c.use === 'claim' ? 'Proves it' : 'Scene only',
      }),
    ]),
    h('p', {
      text: `${c.title} · ${c.creator}${c.publishedAt === undefined ? '' : ` · ${c.publishedAt}`}`,
    }),
    h('p', { class: 'muted path', text: c.source }),
    flags.length <= (c.use === 'claim' ? 0 : 1)
      ? null
      : h(
          'ul',
          { class: 'flag-row', 'aria-label': 'Flags' },
          flags
            .slice(c.use === 'claim' ? 0 : 1)
            .map((f) => h('li', { class: 'badge s-needs', text: f })),
        ),
    noteList(c.notes, 'warn'),
  ]);
}
