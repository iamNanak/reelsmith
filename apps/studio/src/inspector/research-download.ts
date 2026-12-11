// Research, step 4: plan_broll_download shows every file, source and size; nothing downloads
// until the user presses Approve, which passes the list's token to download_broll, call after call.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import { researchApi, type DownloadAnswer } from '../research-api.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { checkbox, emptyNote, type InspectorCtx } from './context.js';
import { noteList, refresh, runLong, runRow, segmented, setRunProgress } from './panel-kit.js';
import { percentDone } from './research-forms.js';
import {
  count,
  footageOf,
  itemWords,
  sizeText,
  totalSize,
  type RApproval,
  type RItem,
  type RRecord,
} from './research-model.js';
import { reloadRecord, type ResearchState } from './research-state.js';

const LIST_KEY = 'research-list';
const GET_KEY = 'research-download';
/** download_broll works ~40 s a call; this caps one Approve at about 20 minutes. */
const MAX_CALLS = 30;

async function list(ctx: InspectorCtx, s: ResearchState, kind: 'proxy' | 'sections') {
  const r = s.record;
  if (r === undefined) return;
  const candidates = [...s.proxies];
  const answer = await runLong(ctx.store, {
    key: LIST_KEY,
    label: 'Making the list',
    work: () =>
      researchApi.planDownload(
        kind === 'proxy'
          ? { researchId: r.id, kind, candidates }
          : { researchId: r.id, kind, height: s.height },
      ),
  });
  if (answer === undefined) return;
  if (!answer.ok || answer.approval === undefined) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  s.approval = answer.approval;
  delete s.dryRun;
  delete s.downloadProblem;
  await reloadRecord(ctx.store, s);
}

function problemOf(answer: DownloadAnswer): { code: string; text: string } {
  const e = answer.error as { code?: string } | undefined;
  return { code: e?.code ?? '', text: errorText(answer) };
}

interface ListAt {
  readonly a: RApproval;
  readonly id: string;
}

async function dryRun(ctx: InspectorCtx, s: ResearchState, { a, id }: ListAt) {
  const answer = await runLong(ctx.store, {
    key: GET_KEY,
    label: 'Listing the commands',
    work: (signal) =>
      researchApi.download({ researchId: id, approvalToken: a.token, dryRun: true }, signal),
  });
  if (answer === undefined) return;
  if (!answer.ok) s.downloadProblem = problemOf(answer);
  else s.dryRun = answer.commands ?? [];
  refresh(ctx.store);
}

/** Calls again with the same token until nothing is left; each call resumes where the last stopped. */
async function approve(ctx: InspectorCtx, s: ResearchState, { a, id }: ListAt) {
  delete s.downloadProblem;
  const total = a.items.length;
  await runLong(ctx.store, {
    key: GET_KEY,
    label: 'Downloading',
    work: async (signal) => {
      for (let i = 0; i < MAX_CALLS; i += 1) {
        const answer = await researchApi.download(
          { researchId: id, approvalToken: a.token, dryRun: false },
          signal,
        );
        if (!answer.ok) {
          s.downloadProblem = problemOf(answer);
          return;
        }
        const left = answer.left?.length ?? 0;
        setRunProgress(ctx.store, GET_KEY, {
          percent: percentDone(total, total - left),
          stage: `${String(total - left)} of ${String(total)} files`,
        });
        if (left === 0) return;
      }
    },
  });
  await reloadRecord(ctx.store, s);
}

export function downloadSection(ctx: InspectorCtx, s: ResearchState): HTMLElement[] {
  const r = s.record;
  if (r === undefined || r.candidates.length === 0)
    return [emptyNote('Log at least one clip first (step 2).')];
  const pending = pendingApproval(r, s);
  return [
    h('p', {
      class: 'hint',
      text: 'Nothing is downloaded until you read the list and press Approve.',
    }),
    ...proxyPicker(ctx, s, r),
    h('h4', { class: 'sub-head', text: 'Passed moments, sharp' }),
    segmented({
      label: 'Download quality',
      options: [
        { value: '1080', label: '1080p' },
        { value: '2160', label: '4K', hint: 'Larger files' },
      ],
      value: String(s.height) as '1080' | '2160',
      onChange: (v) => {
        s.height = Number(v);
        refresh(ctx.store);
      },
    }),
    runRow(LIST_KEY) ?? textButton('List the passed moments', () => void list(ctx, s, 'sections')),
    ...(pending === undefined ? [] : approvalParts(ctx, s, { r, a: pending })),
  ];
}

/** This visit's list, else a saved one with files still to fetch. */
function pendingApproval(r: RRecord, s: ResearchState): RApproval | undefined {
  if (s.approval !== undefined) return s.approval;
  const a = r.approval;
  return a === undefined || a.items.every((i) => onDisk(r, i)) ? undefined : a;
}

function onDisk(r: RRecord, i: RItem): boolean {
  return r.downloads.some((d) => d.fileName === i.fileName && d.candidate === i.candidate);
}

function proxyPicker(ctx: InspectorCtx, s: ResearchState, r: RRecord): HTMLElement[] {
  const want = r.candidates.filter((c) => footageOf(r, c) === undefined);
  if (want.length === 0) return [];
  return [
    h('h4', { class: 'sub-head', text: 'Low-res copies, to pick moments on' }),
    h(
      'div',
      { class: 'check-grid' },
      want.map((c) =>
        checkbox(`${c.id} · ${c.title}`, s.proxies.has(c.id), (on) => {
          if (on) s.proxies.add(c.id);
          else s.proxies.delete(c.id);
        }),
      ),
    ),
    runRow(LIST_KEY) ?? textButton('List low-res copies', () => void list(ctx, s, 'proxy')),
  ];
}

function approvalParts(
  ctx: InspectorCtx,
  s: ResearchState,
  at: { r: RRecord; a: RApproval },
): HTMLElement[] {
  const { r, a } = at;
  const left = a.items.filter((i) => !onDisk(r, i)).length;
  const listAt = { a, id: r.id };
  return [
    h('h4', {
      class: 'sub-head',
      text: `To approve: ${count(a.items.length, 'file')}, ${totalSize(a.items)} (estimated)`,
    }),
    itemList(r, a),
    problemNote(s),
    s.dryRun === undefined ? null : commandList(s.dryRun),
    runRow(GET_KEY) ??
      h('div', { class: 'btn-row' }, [
        textButton('See the commands (dry run)', () => void dryRun(ctx, s, listAt)),
        left === 0
          ? h('span', { class: 'muted', text: 'All files are on disk.' })
          : textButton(
              approveLabel(a.items.filter((i) => !onDisk(r, i))),
              () => void approve(ctx, s, listAt),
              'primary',
            ),
      ]),
  ].filter((n): n is HTMLElement => n !== null);
}

/** Files the user saved themselves are only recorded; say so instead of "download". */
function approveLabel(left: readonly RItem[]): string {
  const fetch = left.filter((i) => i.kind !== 'on-disk').length;
  if (fetch === 0) return `Approve: use ${String(left.length)} file(s) already on this computer`;
  return `Approve and download ${String(fetch)}`;
}

function itemList(r: RRecord, a: RApproval): HTMLElement {
  return h(
    'ol',
    { class: 'approve-list', 'aria-label': 'Files to approve' },
    a.items.map((i) => {
      const done = onDisk(r, i);
      return h('li', { class: done ? 'is-done' : '' }, [
        h('span', { class: 'mono', text: i.fileName }),
        h('span', {
          class: 'muted',
          text: [
            itemWords(i),
            i.kind === 'on-disk' ? '' : sizeText(i.estimatedBytes),
            done ? 'on disk' : '',
          ]
            .filter((part) => part !== '')
            .join(' · '),
        }),
        h('span', { class: 'muted path', text: i.source }),
      ]);
    }),
  );
}

function commandList(commands: readonly (readonly string[])[]): HTMLElement {
  if (commands.length === 0)
    return noteList(['Nothing to fetch: every file is already on this computer.']) ?? h('span');
  return h('div', { class: 'dry-run' }, [
    h('p', {
      class: 'hint',
      text: 'Dry run: nothing was downloaded. These are the commands Approve would run:',
    }),
    h('pre', { class: 'commands', tabindex: 0 }, [commands.map((c) => c.join(' ')).join('\n')]),
  ]);
}

function problemNote(s: ResearchState): HTMLElement | null {
  const p = s.downloadProblem;
  if (p === undefined) return null;
  const lines = [p.text];
  if (p.code === 'BROLL_DOWNLOADER_MISSING')
    lines.push(
      'Or skip the download: save the clip into your B-roll folder yourself, then log it in step 2 as a file from the folder.',
    );
  return noteList(lines, 'warn');
}
