// Receipts: the real post or headline behind a claim, fetched from a public link (or a pasted
// Discord chat), previewed as read, then added on the selected words. A field the source did
// not give is shown as UNKNOWN, never filled in.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import type { Command } from '../commands.js';
import { featureApi } from '../feature-api.js';
import { h, input } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { anchorOrPlayhead, emptyNote, selectionNote, type InspectorCtx } from './context.js';
import { directorFor, parseChat, type Receipt } from './broll-state.js';
import { receiptSlot } from './feature-model.js';
import { more, refresh, runLong, runRow } from './panel-kit.js';

const KEY = 'broll-receipt';
const UNKNOWN = 'UNKNOWN';

const fetched: {
  card?: Receipt | undefined;
  command?: Command | undefined;
  message?: string | undefined;
} = {};

function fact(label: string, value: string | undefined): HTMLElement[] {
  const missing = value === undefined || value.trim() === '';
  return [
    h('dt', { text: label }),
    h('dd', { class: missing ? 'unknown' : '', text: missing ? UNKNOWN : value }),
  ];
}

/** The fetched card, exactly as read. */
export function receiptCard(r: Receipt): HTMLElement {
  const said =
    r.text ??
    (r.messages === undefined
      ? undefined
      : r.messages.map((m) => `${m.author ?? '…'}: ${m.text}`).join('\n'));
  return h('dl', { class: 'receipt-card', 'aria-label': 'Fetched receipt' }, [
    ...fact('Source', r.source),
    ...fact('Author', r.author),
    ...fact('Date', r.publishedAt),
    ...fact('Says', said),
    ...fact('Link', r.url),
  ]);
}

/** The beat to source: the receipt slot plus the pasted chat, else the link. */
function receiptChoice(ctx: InspectorCtx, req: { url: string; chat: string }) {
  const s = directorFor(ctx.store.get().analysis?.id ?? '');
  const slot =
    s.plan === undefined ? undefined : receiptSlot(s.plan, anchorOrPlayhead(ctx)?.startWord);
  if (s.plan === undefined || slot === undefined) return undefined;
  const chat = parseChat(req.chat);
  if (chat.length === 0 && req.url.trim() === '') return undefined;
  const how = chat.length > 0 ? { chat: { messages: chat } } : { url: req.url.trim() };
  return { planBrollId: s.plan.planBrollId, choice: { ...slot, ...how } };
}

async function fetchReceipt(ctx: InspectorCtx, req: { url: string; chat: string }): Promise<void> {
  const picked = receiptChoice(ctx, req);
  if (picked === undefined) {
    toast(ctx.store, 'Paste a link or a chat first', 'error');
    return;
  }
  const { planBrollId, choice } = picked;
  const answer = await runLong(ctx.store, {
    key: KEY,
    label: 'Fetching the receipt',
    work: (signal) => featureApi.brollSource({ planBrollId, approve: [choice] }, signal),
  });
  if (answer === undefined) return;
  if (!answer.ok) toast(ctx.store, errorText(answer), 'error');
  const beat = (answer['beats'] as { receipt?: Receipt; message?: string }[] | undefined)?.[0];
  fetched.card = beat?.receipt;
  fetched.command = answer.commands?.[0];
  fetched.message = beat?.message;
  refresh(ctx.store);
}

/** The fetched card's visual, moved onto the selected words. */
function addOnSelection(ctx: InspectorCtx): void {
  const sel = anchorOrPlayhead(ctx);
  const visual = fetched.command?.['visual'] as Record<string, unknown> | undefined;
  if (sel === undefined || visual === undefined) return;
  const moved = { ...visual, anchor: { startWord: sel.startWord, endWord: sel.endWord } };
  void ctx.edit({
    commands: [{ op: 'add_visual', visual: moved }],
    description: 'Add a receipt card',
  });
}

export function receiptSection(ctx: InspectorCtx): HTMLElement[] {
  const s = directorFor(ctx.state.analysis?.id ?? '');
  if (s.plan === undefined)
    return [emptyNote('Plan B-roll first: receipts go on a line that names a post or headline.')];
  if (receiptSlot(s.plan, undefined) === undefined)
    return [
      emptyNote(
        'No line in this clip points at a public post or headline, so there is nothing to back with a receipt.',
      ),
    ];
  const url = input({
    type: 'url',
    placeholder: 'Paste a public link',
    'aria-label': 'Receipt link',
  });
  const chat = h('textarea', {
    class: 'input',
    rows: 3,
    placeholder: 'Name: what they said',
    'aria-label': 'Pasted Discord chat',
  });
  const go = () => void fetchReceipt(ctx, { url: url.value, chat: chat.value });
  return [
    selectionNote(ctx.state),
    url,
    more('Or paste a Discord chat (names hidden)', [chat]),
    runRow(KEY) ?? textButton('Fetch and preview', go),
    fetched.card === undefined ? null : receiptCard(fetched.card),
    fetched.message === undefined ? null : h('p', { class: 'needs', text: fetched.message }),
    fetched.command === undefined
      ? null
      : textButton(
          'Add on selected words',
          () => {
            addOnSelection(ctx);
          },
          'primary',
        ),
  ].filter((n): n is HTMLElement => n !== null);
}
