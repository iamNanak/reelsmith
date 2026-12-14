// Clips (shorts): find_clips ranks spans of whole sentences by a virality score out of 100
// with graded parts; open one as its own plan (clip_to_plan) and render it in the shapes chosen.
import { applyAnswer, toast } from '../actions.js';
import { api, errorText, followJob, jobView, type ToolAnswer } from '../api.js';
import { featureApi } from '../feature-api.js';
import type { Store } from '../store.js';
import { h, input, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { checkbox, emptyNote } from './context.js';
import { gradeRows, type FoundClip } from './clips-model.js';
import { more, refresh, runLong, runRow, secs, segmented, setRunProgress } from './panel-kit.js';

const LENGTHS = [
  { value: 'auto', label: 'Auto', hint: 'Favours 20–60 s' },
  { value: '0-30s', label: '< 30 s' },
  { value: '30-60s', label: '30–60 s' },
  { value: '60-90s', label: '60–90 s' },
  { value: '90s-3m', label: '1.5–3 min' },
] as const;
type Length = (typeof LENGTHS)[number]['value'];

/** What the clips list needs from where it shows: the Clips tab or the "Pick a moment" screen. */
interface ClipsHost {
  readonly store: Store;
  startRender(): void;
  /** False when the clip's plan is no longer wanted (the person left); nothing is applied. */
  canOpen?(): boolean;
  /** Called once a picked clip is the plan, before any render; false stops the render. */
  opened?(): boolean;
}

const CANVASES = ['9:16', '1:1', '16:9'] as const;
const FIND_KEY = 'clips-find';
const OPEN_KEY = 'clips-open';

const state: {
  forAnalysis?: string;
  prompt: string;
  length: Length;
  clips?: FoundClip[];
  canvases: Set<string>;
  cover: boolean;
} = { prompt: '', length: 'auto', canvases: new Set(['9:16']), cover: true };

/** Calls a tool that may hand back a job first; follows the job (cancellable) and asks again. */
async function untilDone(
  store: Store,
  req: { key: string; ask: () => Promise<ToolAnswer>; signal: AbortSignal },
): Promise<ToolAnswer> {
  const first = await req.ask();
  if (typeof first['jobId'] !== 'string' || first['state'] === 'succeeded') return first;
  const jobId = first['jobId'];
  const stop = () => void api.cancel(jobId);
  req.signal.addEventListener('abort', stop);
  setRunProgress(store, req.key, jobView(first));
  const done = await followJob(
    jobId,
    (job) => {
      setRunProgress(store, req.key, job);
    },
    req.signal,
  );
  req.signal.removeEventListener('abort', stop);
  if (done['state'] !== 'succeeded') throw new Error(errorText(done as ToolAnswer));
  return req.ask();
}

async function find(ctx: ClipsHost): Promise<void> {
  const analysis = ctx.store.get().analysis;
  if (analysis === undefined) return;
  const body = {
    analysisId: analysis.id,
    length: state.length,
    ...(state.prompt.trim() === '' ? {} : { prompt: state.prompt.trim() }),
  };
  const answer = await runLong(ctx.store, {
    key: FIND_KEY,
    label: 'Finding clips',
    work: (signal) =>
      untilDone(ctx.store, {
        key: FIND_KEY,
        ask: () => featureApi.findClips(body, signal),
        signal,
      }),
  });
  if (answer === undefined) return;
  if (!answer.ok) toast(ctx.store, errorText(answer), 'error');
  state.forAnalysis = analysis.id;
  state.clips = (answer['clips'] as FoundClip[] | undefined) ?? [];
  refresh(ctx.store);
}

/**
 * Applies clip_to_plan's plan. The clip's own analysis is swapped in first (the plan checks read
 * it); if the plan is rejected the source analysis and render come back.
 */
async function applyClipPlan(
  store: Store,
  req: { answer: ToolAnswer; analysisId: string; clipId: string },
): Promise<boolean> {
  const { answer } = req;
  const planAnalysis =
    typeof answer['planAnalysis'] === 'string' ? answer['planAnalysis'] : req.analysisId;
  const before = { analysis: store.get().analysis, render: store.get().render };
  if (planAnalysis !== before.analysis?.id) {
    const { analysis } = await api.analysis(planAnalysis);
    store.set({ analysis, render: { status: 'idle', outputs: [], warnings: [] } });
  }
  if (applyAnswer(store, { ...answer, history: [] }, `Opened clip ${req.clipId}`)) return true;
  store.set(before);
  return false;
}

async function openClip(ctx: ClipsHost, req: { clip: FoundClip; render: boolean }): Promise<void> {
  const { clip } = req;
  const analysisId = state.forAnalysis;
  if (analysisId === undefined) return;
  const body = { analysisId, clipId: clip.id, canvases: [...state.canvases], cover: state.cover };
  const answer = await runLong(ctx.store, {
    key: OPEN_KEY,
    label: 'Making the clip plan',
    work: (signal) =>
      untilDone(ctx.store, { key: OPEN_KEY, ask: () => featureApi.clipToPlan(body), signal }),
  });
  if (answer === undefined || ctx.canOpen?.() === false) return;
  if (!(await applyClipPlan(ctx.store, { answer, analysisId, clipId: clip.id }))) return;
  toast(ctx.store, `Clip ${clip.id} is now the plan`);
  if (ctx.opened?.() === false) return;
  if (req.render) ctx.startRender();
}

/** Drops clips found in another source, so a newly picked source starts with an empty list. */
export function forgetOtherClips(analysisId: string): void {
  if (state.forAnalysis === analysisId) return;
  delete state.forAnalysis;
  delete state.clips;
}

export function clipsTab(ctx: ClipsHost): HTMLElement[] {
  const prompt = input({
    value: state.prompt,
    placeholder: 'Optional: what you want, e.g. the bit about pricing',
    'aria-label': 'What to look for',
  });
  prompt.addEventListener('input', () => {
    state.prompt = prompt.value;
  });
  const length = segmented({
    label: 'Clip length',
    options: LENGTHS,
    value: state.length,
    onChange: (value) => {
      state.length = value;
      refresh(ctx.store);
    },
  });
  return [
    section('Find shorts in this video', [
      h('p', {
        class: 'hint',
        text: 'Ranks whole-sentence clips by how shareable they are, out of 100, and says why.',
      }),
      prompt,
      length,
      runRow(FIND_KEY) ??
        textButton(
          state.clips === undefined ? 'Find clips' : 'Find again',
          () => void find(ctx),
          'primary',
        ),
    ]),
    state.clips === undefined
      ? null
      : section(`Clips (${String(state.clips.length)})`, clipList(ctx, state.clips)),
  ].filter((n): n is HTMLElement => n !== null);
}

function shapesRow(): HTMLElement {
  return h('div', { class: 'check-grid', role: 'group', 'aria-label': 'Shapes to render' }, [
    ...CANVASES.map((c) =>
      checkbox(c, state.canvases.has(c), (on) => {
        if (on) state.canvases.add(c);
        else if (state.canvases.size > 1) state.canvases.delete(c);
      }),
    ),
    checkbox('Cover image', state.cover, (on) => {
      state.cover = on;
    }),
  ]);
}

function clipList(ctx: ClipsHost, clips: readonly FoundClip[]): HTMLElement[] {
  if (clips.length === 0)
    return [emptyNote('No span of whole sentences fits this length; try Auto.')];
  return [
    shapesRow(),
    runRow(OPEN_KEY) ?? h('span', { hidden: true }),
    h(
      'ol',
      { class: 'clip-list' },
      clips.map((clip) => clipRow(ctx, clip)),
    ),
  ];
}

function scoreClass(score: number): string {
  if (score >= 75) return 'high';
  return score >= 55 ? 'mid' : 'low';
}

function clipHead(clip: FoundClip): HTMLElement {
  const score = Math.round(clip.score);
  return h('div', { class: 'clip-head' }, [
    h('span', {
      class: `score ${scoreClass(score)}`,
      text: String(score),
      'aria-label': `Score ${String(score)} out of 100`,
    }),
    h('div', {}, [
      h('strong', { text: clip.title ?? `Clip ${clip.id}` }),
      h('p', {
        class: 'mono muted',
        text: `${secs(clip.startMs)}–${secs(clip.endMs)} · ${secs(clip.endMs - clip.startMs)}`,
      }),
    ]),
  ]);
}

function clipWhy(clip: FoundClip): HTMLElement {
  const facts = gradeRows(clip).flatMap((g) => [
    h('dt', { text: g.part }),
    h('dd', { text: g.reason }),
  ]);
  const note = clip.scoreNote;
  return more(`Why ${clip.id} scores ${String(Math.round(clip.score))}`, [
    h('dl', { class: 'beat-facts' }, facts),
    note === undefined ? h('span', { hidden: true }) : h('p', { class: 'needs', text: note }),
  ]);
}

function clipRow(ctx: ClipsHost, clip: FoundClip): HTMLElement {
  const text = clip.text.length > 160 ? `${clip.text.slice(0, 159)}…` : clip.text;
  const grades = gradeRows(clip).map((g) =>
    h('span', { class: 'grade', title: g.reason, text: `${g.part} ${g.grade}` }),
  );
  return h('li', { class: 'clip' }, [
    clipHead(clip),
    h('p', { class: 'clip-text', text: `“${text}”` }),
    h('div', { class: 'grade-row', 'aria-label': 'Grades' }, grades),
    clipWhy(clip),
    h('div', { class: 'btn-row' }, [
      textButton('Open as plan', () => void openClip(ctx, { clip, render: false })),
      textButton('Open and render', () => void openClip(ctx, { clip, render: true }), 'primary'),
    ]),
  ]);
}
