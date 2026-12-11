// Clean audio: voice enhancement and censoring (render options, saved per clip), the brand
// vocabulary (names spelled one way in every reel) and the words whisper was unsure of.
import { toast } from '../actions.js';
import { errorText } from '../api.js';
import { featureApi } from '../feature-api.js';
import { misheardOf } from '../misheard.js';
import { ENHANCE_LEVELS, setRenderOptions, type CensorOptions } from '../render-options.js';
import { h, input, section } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import { checkbox, emptyNote, listRow, type InspectorCtx } from './context.js';
import { termOf, wordList, type Term } from './feature-model.js';
import { noteList, refresh, segmented } from './panel-kit.js';

const ENHANCE_WORDS: Readonly<Record<string, string>> = {
  off: 'Off',
  light: 'Light',
  standard: 'Standard',
  strong: 'Strong',
};

const vocab: { terms?: Term[] } = {};

function enhanceSection(ctx: InspectorCtx): HTMLElement {
  const value = ctx.state.renderOptions.enhanceAudio ?? 'off';
  return section('Enhance voice', [
    h('p', {
      class: 'hint',
      text: 'Takes hiss and rumble down and evens the level. Standard suits most phone clips; Strong a noisy room. Applies when you render.',
    }),
    segmented({
      label: 'Voice clean-up',
      options: ENHANCE_LEVELS.map((v) => ({ value: v, label: ENHANCE_WORDS[v] ?? v })),
      value,
      onChange: (enhanceAudio) => {
        setRenderOptions(ctx.store, { enhanceAudio });
      },
    }),
  ]);
}

type SetCensor = (patch: Partial<CensorOptions> | undefined) => void;

/** The censor's details, shown only once it is on. */
function censorDetails(c: CensorOptions, set: SetCensor): HTMLElement[] {
  const words = input({
    value: c.words.join(', '),
    placeholder: 'Your words, e.g. darn, act*',
    'aria-label': 'Extra words to hide',
  });
  words.addEventListener('change', () => {
    set({ words: wordList(words.value) });
  });
  const mode = segmented({
    label: 'How',
    options: [
      { value: 'bleep', label: 'Bleep' },
      { value: 'mute', label: 'Mute' },
    ],
    value: c.mode,
    onChange: (next) => {
      set({ mode: next });
    },
  });
  const builtIn = checkbox('Use the built-in list (English and Hinglish)', c.defaultList, (on) => {
    set({ defaultList: on });
  });
  const hint = 'End a word with * to catch every word that starts with it.';
  return [mode, builtIn, words, h('p', { class: 'hint', text: hint })];
}

function censorSection(ctx: InspectorCtx): HTMLElement {
  const c = ctx.state.renderOptions.censor;
  const set: SetCensor = (patch) => {
    const base: CensorOptions = c ?? { mode: 'bleep', words: [], defaultList: true };
    setRenderOptions(ctx.store, {
      censor: patch === undefined ? undefined : { ...base, ...patch },
    });
  };
  const label = 'Hide curse words (bleep in the sound, f*** in the captions)';
  return section('Censor', [
    checkbox(label, c !== undefined, (on) => {
      set(on ? {} : undefined);
    }),
    ...(c === undefined ? [] : censorDetails(c, set)),
  ]);
}

async function changeVocab(
  ctx: InspectorCtx,
  body: { add?: Term[]; remove?: string[] },
): Promise<void> {
  const answer = await featureApi
    .brandVocabulary(body)
    .catch((e: unknown) => ({ ok: false, text: String(e) }));
  if (!answer.ok) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  vocab.terms = ((answer as Record<string, unknown>)['terms'] as Term[] | undefined) ?? [];
  if (body.add !== undefined || body.remove !== undefined)
    toast(ctx.store, 'Brand words saved; new plans use them');
  refresh(ctx.store);
}

function termRow(ctx: InspectorCtx, t: Term): HTMLElement {
  return listRow(
    [
      h('strong', { text: t.term }),
      h('span', {
        text:
          (t.soundsLike ?? []).length === 0
            ? 'any spelling'
            : `heard as ${(t.soundsLike ?? []).join(', ')}`,
      }),
    ],
    [
      iconButton({
        icon: 'trash',
        label: `Remove ${t.term}`,
        onClick: () => void changeVocab(ctx, { remove: [t.term] }),
      }),
    ],
  );
}

function vocabIntro(ctx: InspectorCtx): HTMLElement {
  return section('Brand words', [
    h('p', {
      class: 'hint',
      text: 'Names spelled one way in every reel: products, brands, people, places.',
    }),
    textButton('Show brand words', () => void changeVocab(ctx, {})),
  ]);
}

function vocabSection(ctx: InspectorCtx): HTMLElement {
  if (vocab.terms === undefined) return vocabIntro(ctx);
  const term = input({
    placeholder: 'As it must appear, e.g. Reelsmith',
    'aria-label': 'Brand word',
  });
  const like = input({
    placeholder: 'Heard as (optional), e.g. real smith',
    'aria-label': 'How the transcript writes it',
  });
  const add = () => {
    const next = termOf(term.value, like.value);
    if (next !== undefined) void changeVocab(ctx, { add: [next] });
  };
  return section(`Brand words (${String(vocab.terms.length)})`, [
    vocab.terms.length === 0
      ? emptyNote('No brand words yet.')
      : h(
          'ul',
          { class: 'list term-list' },
          vocab.terms.map((t) => termRow(ctx, t)),
        ),
    term,
    like,
    h('div', { class: 'btn-row' }, [
      textButton('Add brand word', add, 'primary'),
      textButton('Apply to this plan', () => void ctx.replace((plan) => plan, 'Apply brand words')),
    ]),
  ]);
}

function misheardSection(ctx: InspectorCtx): HTMLElement | null {
  const unsure = misheardOf(ctx.state.issues);
  if (unsure.length === 0) return null;
  return section('Check these names', [
    noteList(
      [
        'Whisper was unsure of these words and they look like names. They are underlined on the timeline. Pick one to fix it in Text › Replace everywhere, or add it as a brand word.',
      ],
      'warn',
    ),
    h(
      'div',
      { class: 'misheard' },
      unsure.map((m) => {
        const chip = h('button', { type: 'button', class: 'chip', text: m.text });
        chip.addEventListener('click', () => {
          ctx.store.set({ selection: { startWord: m.startWord, endWord: m.endWord } });
        });
        return chip;
      }),
    ),
  ]);
}

export function cleanAudioSection(ctx: InspectorCtx): HTMLElement[] {
  return [enhanceSection(ctx), censorSection(ctx), vocabSection(ctx), misheardSection(ctx)].filter(
    (n): n is HTMLElement => n !== null,
  );
}
