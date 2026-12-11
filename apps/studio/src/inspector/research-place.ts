// Research, steps 5 and 6: place_broll_windows puts the passed, on-disk moments on the reel in one
// undoable edit; after a render, write_broll_credits writes the credits file next to it.
import { toast } from '../actions.js';
import { errorText, mediaUrl } from '../api.js';
import { answerError, researchApi } from '../research-api.js';
import { h } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { emptyNote, type InspectorCtx } from './context.js';
import { noteList, refresh, runLong, runRow } from './panel-kit.js';
import { count } from './research-model.js';
import type { ResearchState } from './research-state.js';

const PLACE_KEY = 'research-place';
const CREDITS_KEY = 'research-credits';

async function place(ctx: InspectorCtx, s: ResearchState): Promise<void> {
  const r = s.record;
  const planId = ctx.store.get().planId;
  if (r === undefined) return;
  const answer = await runLong(ctx.store, {
    key: PLACE_KEY,
    label: 'Placing the moments',
    work: () =>
      researchApi.place({ researchId: r.id, ...(planId === undefined ? {} : { planId }) }),
  });
  if (answer === undefined) return;
  const commands = answer.commands ?? [];
  if (!answer.ok || commands.length === 0) {
    toast(ctx.store, answerError(answer), 'error');
    return;
  }
  const ok = await ctx.edit({
    commands,
    description: `Place researched B-roll (${String(commands.length)})`,
  });
  s.placed = ok
    ? [
        `Placed ${count(commands.length, 'moment')}. Undo takes them all off.`,
        ...(answer.warnings ?? []),
      ]
    : [];
  refresh(ctx.store);
}

export function placeSection(ctx: InspectorCtx, s: ResearchState): HTMLElement[] {
  const r = s.record;
  const passed = r?.windows.filter((w) => w.verdict === 'pass').length ?? 0;
  if (r === undefined || passed === 0)
    return [emptyNote('Pass at least one moment first (step 3).')];
  return [
    h('p', {
      class: 'hint',
      text: `${count(passed, 'moment')} passed. Each goes on its beat’s words, played from the picked second. Moments still to download are left out.`,
    }),
    s.placed.length > 0
      ? null
      : (runRow(PLACE_KEY) ?? textButton('Place on the reel', () => void place(ctx, s), 'primary')),
    noteList(s.placed),
  ].filter((n): n is HTMLElement => n !== null);
}

async function credits(ctx: InspectorCtx, s: ResearchState, jobId: string): Promise<void> {
  const r = s.record;
  if (r === undefined) return;
  const answer = await runLong(ctx.store, {
    key: CREDITS_KEY,
    label: 'Writing the credits',
    work: () => researchApi.credits({ researchId: r.id, jobId }),
  });
  if (answer === undefined) return;
  if (!answer.ok || answer.path === undefined) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  s.credits = { path: answer.path, text: answer.text ?? '' };
  refresh(ctx.store);
}

export function creditsSection(ctx: InspectorCtx, s: ResearchState): HTMLElement[] {
  const { render } = ctx.state;
  if (s.record === undefined) return [emptyNote('Research the clip first (step 1).')];
  const jobId = render.status === 'done' ? render.jobId : undefined;
  if (jobId === undefined)
    return [emptyNote('Render the reel first; the credits file goes next to it.')];
  const written = s.credits;
  return [
    h('p', {
      class: 'hint',
      text: 'Lists every creator, link and moment used, and that you still need their permission before posting.',
    }),
    runRow(CREDITS_KEY) ??
      textButton(
        written === undefined ? 'Write the credits file' : 'Write it again',
        () => void credits(ctx, s, jobId),
        written === undefined ? 'primary' : '',
      ),
    ...(written === undefined
      ? []
      : [
          h('a', {
            class: 'btn',
            href: mediaUrl(written.path),
            target: '_blank',
            rel: 'noopener noreferrer',
            text: 'Open the credits file',
          }),
          h('p', { class: 'muted path', text: written.path }),
          h('pre', { class: 'commands', tabindex: 0, 'aria-label': 'Credits' }, [written.text]),
        ]),
  ];
}
