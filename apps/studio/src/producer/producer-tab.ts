// The Producer tab: the comment thread (what was asked, what it became), style from a link or a
// reel, and a new edit from several clips.
import type { InspectorCtx } from '../inspector/context.js';
import type { CommentEntry } from '../store.js';
import { h, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { commentOnSelection } from './comment-box.js';
import { joinForm } from './join-form.js';
import { styleSection } from './style-section.js';

const STATUS: Readonly<Record<CommentEntry['status'], string>> = {
  pending: 'Working…',
  applied: 'Done',
  rejected: 'Not applied',
  unclear: 'Not sure what to change',
};

function commentRow(entry: CommentEntry): HTMLElement {
  const by = entry.source === 'claude' ? ' · asked Claude' : '';
  return h('li', { class: `comment-row ${entry.status}` }, [
    h('div', { class: 'comment-head' }, [
      h('strong', { text: entry.text }),
      h('span', { class: 'comment-status', text: `${STATUS[entry.status]}${by}` }),
    ]),
    h('p', { class: 'muted', text: `On ${entry.about}` }),
    entry.detail === undefined || entry.detail === ''
      ? null
      : h('p', { class: 'comment-detail', text: entry.detail }),
  ]);
}

function thread(ctx: InspectorCtx): HTMLElement {
  const comments = ctx.state.comments;
  return section('Comment to edit', [
    h('p', {
      class: 'hint',
      text: 'Select words, a caption or a graphic on the timeline, then press C (or the button) and say what to change: “cut this”, “make this bigger”, “add a whoosh here”. Each comment is one step you can undo.',
    }),
    textButton(
      'Comment on the selection',
      () => {
        commentOnSelection(ctx.store, ctx.playheadMs());
      },
      'primary',
    ),
    comments.length === 0
      ? null
      : h('ol', { class: 'list comment-thread' }, [...comments].reverse().map(commentRow)),
  ]);
}

export function producerTab(ctx: InspectorCtx): HTMLElement[] {
  return [
    thread(ctx),
    styleSection(ctx),
    section('New edit from several clips', [
      h('p', {
        class: 'hint',
        text: 'The clips are joined into one file in this order and analysed as one reel; the timeline marks where each clip starts.',
      }),
      joinForm(ctx.store),
    ]),
  ];
}
