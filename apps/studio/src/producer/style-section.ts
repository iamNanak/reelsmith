// Style from a link (Reels, TikTok, Shorts) or a reel file: learn it with clone_style, show what
// was learned in plain words, apply it as one undoable step.
import type { StyleProfile } from '@reelsmith/schema';
import { applyAnswer, ids, toast } from '../actions.js';
import { errorText, type ToolAnswer } from '../api.js';
import type { InspectorCtx } from '../inspector/context.js';
import { blankMessage } from '../inspector/form-rules.js';
import type { Store } from '../store.js';
import { field, h, input, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import { producerApi } from './producer-api.js';
import { describeProfile } from './pure.js';

async function learn(store: Store, req: { link?: string; path?: string; name: string }) {
  store.set({
    busy:
      req.link === undefined ? 'Learning the style' : 'Fetching the reel and learning its style',
  });
  try {
    const answer = await producerApi.learn(req);
    store.set({ busy: undefined });
    if (answer.ok && answer.profile !== undefined) {
      store.set({ learned: { profile: answer.profile, reference: answer.reference ?? '' } });
    } else toast(store, errorText(answer as ToolAnswer), 'error');
  } catch (error) {
    store.set({ busy: undefined });
    toast(store, error instanceof Error ? error.message : String(error), 'error');
  }
}

async function apply(store: Store, profile: StyleProfile) {
  const current = ids(store);
  if (current === undefined) return;
  store.set({ busy: `Style from “${profile.name}”` });
  const answer = await producerApi.applyStyle({ ...current, profile });
  if (applyAnswer(store, answer, `Style from “${profile.name}”`))
    toast(store, `Applied the style of “${profile.name}”`);
}

function learnedCard(ctx: InspectorCtx): HTMLElement | null {
  const learned = ctx.state.learned;
  if (learned === undefined) return null;
  return h('div', { class: 'learned' }, [
    h('p', { class: 'selection-note', text: `Learned “${learned.profile.name}”` }),
    h(
      'dl',
      { class: 'learned-list' },
      describeProfile(learned.profile).flatMap((row) => [
        h('dt', { text: row.label }),
        h('dd', { text: row.value }),
      ]),
    ),
    textButton('Apply this style', () => void apply(ctx.store, learned.profile), 'primary'),
  ]);
}

export function styleSection(ctx: InspectorCtx): HTMLElement {
  const link = input({
    placeholder: 'https://www.instagram.com/reel/…',
    'aria-label': 'Reel, TikTok or Shorts link',
    type: 'url',
  });
  const file = input({
    placeholder: '/Users/you/Movies/reference.mp4',
    'aria-label': 'Reference reel file',
  });
  const name = input({ placeholder: 'A name for the style', 'aria-label': 'Style name' });
  const named = () => (name.value.trim() === '' ? 'Reference style' : name.value.trim());
  return section('Style from a link or a reel', [
    field(
      'Link',
      link,
      'Fetched with yt-dlp if you have it installed; nothing else is downloaded.',
    ),
    textButton('Learn from the link', () => {
      const blank = blankMessage(link.value, 'Paste a link to a reel first.');
      if (blank !== undefined) toast(ctx.store, blank);
      else void learn(ctx.store, { link: link.value.trim(), name: named() });
    }),
    field('Or a reel file', file),
    textButton('Learn from the file', () => {
      const blank = blankMessage(file.value, 'Type the path of a reel file first.');
      if (blank !== undefined) toast(ctx.store, blank);
      else void learn(ctx.store, { path: file.value.trim(), name: named() });
    }),
    field('Name', name),
    learnedCard(ctx),
  ]);
}
