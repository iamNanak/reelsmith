// Quick B-roll on the selected words: a picture or clip from the user's own B-roll folder, or a
// free CC0 / public-domain photo from Openverse with its licence and credit. get_broll fetches
// it and the add is one revise.
import { toast } from '../actions.js';
import { errorText, mediaUrl } from '../api.js';
import { featureApi, type LabelledImage } from '../feature-api.js';
import { h, input } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import {
  anchorOrPlayhead,
  emptyNote,
  selectionNote,
  selectionText,
  type InspectorCtx,
} from './context.js';
import { idInLabel } from './feature-model.js';
import { picturePicker, refresh, runLong, runRow } from './panel-kit.js';

interface Candidate {
  readonly id: string;
  readonly title: string;
  readonly licence: string;
  readonly creator?: string;
}

const folder: {
  dir?: string;
  files?: { id: string; path: string; name: string; video: boolean }[];
  chosen?: string | undefined;
} = {};
const stock: {
  query?: string;
  found: Candidate[];
  images: readonly LabelledImage[];
  chosen?: string;
  problem?: string | undefined;
} = {
  found: [],
  images: [],
};

const ADD_KEY = 'broll-add';
const SEARCH_KEY = 'broll-search';

/** get_broll for one pick on the selection, then one revise with what it returns. */
async function addPick(ctx: InspectorCtx, id: string, what: string): Promise<void> {
  const sel = anchorOrPlayhead(ctx);
  const planId = ctx.store.get().planId;
  if (sel === undefined) return;
  const picks = [{ id, startWord: sel.startWord, endWord: sel.endWord }];
  const answer = await runLong(ctx.store, {
    key: ADD_KEY,
    label: `Getting ${what}`,
    work: (signal) =>
      featureApi.brollGet({ picks, ...(planId === undefined ? {} : { planId }) }, signal),
  });
  if (answer === undefined) return;
  if (!answer.ok || (answer.commands ?? []).length === 0) {
    toast(ctx.store, errorText(answer), 'error');
    return;
  }
  void ctx.edit({ commands: answer.commands ?? [], description: `Add ${what} on the selection` });
}

async function loadFolder(ctx: InspectorCtx): Promise<void> {
  const answer = await featureApi.brollFolder().catch(() => undefined);
  folder.dir = answer?.dir ?? '';
  folder.files = answer?.files ?? [];
  refresh(ctx.store);
}

export function folderSection(ctx: InspectorCtx): HTMLElement[] {
  if (folder.files === undefined) {
    return [
      h('p', { class: 'hint', text: 'Your own pictures and clips (REELSMITH_BROLL_DIR).' }),
      textButton('Show my folder', () => void loadFolder(ctx)),
    ];
  }
  const files = folder.files;
  const images = files.map((f) => ({ src: mediaUrl(f.path), label: f.name }));
  const chosen = files.find((f) => f.id === folder.chosen);
  return [
    h('p', { class: 'hint mono path', text: folder.dir ?? '' }),
    files.length === 0
      ? emptyNote('No pictures or clips in the folder yet. Drop JPG, PNG, MP4 or MOV files there.')
      : folderGrid(ctx, files, images),
    selectionNote(ctx.state),
    runRow(ADD_KEY) ??
      textButton(
        chosen === undefined
          ? 'Pick a file first'
          : `Add ${chosen.video ? 'clip' : 'photo'} on selected words`,
        () => {
          if (chosen !== undefined) void addPick(ctx, chosen.id, chosen.name);
        },
        chosen === undefined ? '' : 'primary',
      ),
  ];
}

function folderGrid(
  ctx: InspectorCtx,
  files: NonNullable<typeof folder.files>,
  images: readonly LabelledImage[],
): HTMLElement {
  const grid = picturePicker({
    images,
    chosen: files.find((f) => f.id === folder.chosen)?.name,
    idOf: (img) => img.label,
    onPick: (name) => {
      folder.chosen = files.find((f) => f.name === name)?.id;
      refresh(ctx.store);
    },
  });
  // Clips show their first frame instead of a broken picture.
  grid.querySelectorAll('img').forEach((img, i) => {
    if (files[i]?.video === true)
      img.replaceWith(
        h('video', { src: img.src, muted: true, preload: 'metadata', 'aria-label': img.alt }),
      );
  });
  return grid;
}

async function search(ctx: InspectorCtx, query: string): Promise<void> {
  const sel = anchorOrPlayhead(ctx);
  const { analysis, planId } = ctx.store.get();
  if (sel === undefined || analysis === undefined || query.trim().length < 2) return;
  const searches = [
    { startWord: sel.startWord, endWord: sel.endWord, query: query.trim().slice(0, 60) },
  ];
  const answer = await runLong(ctx.store, {
    key: SEARCH_KEY,
    label: 'Searching free photos',
    work: (signal) =>
      featureApi.brollFind(
        {
          analysisId: analysis.id,
          ...(planId === undefined ? {} : { planId }),
          searches,
          perMoment: 5,
        },
        signal,
      ),
  });
  if (answer === undefined) return;
  const moment = (
    answer['moments'] as { candidates?: Candidate[]; problem?: string }[] | undefined
  )?.[0];
  stock.query = query;
  stock.found = moment?.candidates ?? [];
  stock.images = answer.images;
  stock.problem = answer.ok ? moment?.problem : errorText(answer);
  delete stock.chosen;
  refresh(ctx.store);
}

export function stockSection(ctx: InspectorCtx): HTMLElement[] {
  const query = input({
    value: stock.query ?? selectionText(ctx.state) ?? '',
    placeholder: 'What to show, e.g. city skyline',
    'aria-label': 'Photo search words',
  });
  const chosen = stock.found.find((c) => c.id === stock.chosen);
  return [
    h('p', {
      class: 'hint',
      text: 'Only CC0 and public-domain photos are offered; each keeps its licence and credit.',
    }),
    query,
    runRow(SEARCH_KEY) ?? textButton('Search', () => void search(ctx, query.value)),
    stock.problem === undefined ? null : emptyNote(stock.problem),
    stock.found.length === 0 ? null : candidateList(ctx),
    chosen === undefined
      ? null
      : h('p', {
          class: 'muted credit',
          text: `${chosen.title} · ${chosen.licence}${chosen.creator === undefined ? '' : ` · by ${chosen.creator}`}`,
        }),
    chosen === undefined
      ? null
      : (runRow(ADD_KEY) ??
        textButton(
          'Add on selected words',
          () => void addPick(ctx, chosen.id, 'a photo'),
          'primary',
        )),
  ].filter((n): n is HTMLElement => n !== null);
}

function candidateList(ctx: InspectorCtx): HTMLElement {
  const pictured = stock.images.filter((img) => idInLabel(img.label) !== '');
  const unseen = stock.found.filter((c) => !pictured.some((img) => idInLabel(img.label) === c.id));
  const choose = (id: string) => {
    stock.chosen = id;
    refresh(ctx.store);
  };
  return h('div', { class: 'stock' }, [
    picturePicker({
      images: pictured,
      chosen: stock.chosen,
      idOf: (img) => idInLabel(img.label),
      onPick: choose,
    }),
    unseen.length === 0
      ? null
      : h(
          'ul',
          { class: 'kit-list', 'aria-label': 'More photos (no preview)' },
          unseen.map((c) => {
            const on = c.id === stock.chosen;
            const name = h('button', {
              type: 'button',
              class: 'kit-name',
              'aria-pressed': String(on),
              text: c.title,
            });
            name.addEventListener('click', () => {
              choose(c.id);
            });
            return h('li', { class: on ? 'kit-row is-on' : 'kit-row' }, [name]);
          }),
        ),
  ]);
}
