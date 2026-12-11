// Several clips → one edit: drop clips (or paste paths), put them in order, join and open.
import { toast } from '../actions.js';
import type { Store } from '../store.js';
import { h, input } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import { joinAndOpen } from './producer-actions.js';
import { producerApi } from './producer-api.js';
import { moveItem } from './pure.js';

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

function clipRow(req: {
  path: string;
  index: number;
  count: number;
  move: (i: number, by: -1 | 1) => void;
  remove: (i: number) => void;
}) {
  const { index } = req;
  return h('li', { class: 'list-row join-row' }, [
    h('div', { class: 'list-main' }, [
      h('span', { class: 'mono', text: String(index + 1) }),
      h('span', { text: fileName(req.path), title: req.path }),
    ]),
    h('div', { class: 'list-actions' }, [
      iconButton({
        icon: 'up',
        label: `Move ${fileName(req.path)} up`,
        onClick: () => {
          req.move(index, -1);
        },
      }),
      iconButton({
        icon: 'down',
        label: `Move ${fileName(req.path)} down`,
        onClick: () => {
          req.move(index, 1);
        },
      }),
      iconButton({
        icon: 'trash',
        label: `Remove ${fileName(req.path)}`,
        onClick: () => {
          req.remove(index);
        },
      }),
    ]),
  ]);
}

function dropZone(add: (paths: string[]) => void, store: Store): HTMLElement {
  const zone = h('div', { class: 'drop-zone', tabindex: 0 }, [
    h('p', { text: 'Drop clips here, in the order they play' }),
  ]);
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('over');
  });
  zone.addEventListener('dragleave', () => {
    zone.classList.remove('over');
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('over');
    const files = [...(e.dataTransfer?.files ?? [])].filter(
      (f) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(f.name),
    );
    store.set({ busy: `Copying ${String(files.length)} clips in` });
    void Promise.all(files.map((f) => producerApi.upload(f)))
      .then(add)
      .catch((error: unknown) => {
        toast(store, error instanceof Error ? error.message : String(error), 'error');
      })
      .finally(() => {
        store.set({ busy: undefined });
      });
  });
  return zone;
}

export function joinForm(store: Store): HTMLElement {
  let paths: string[] = [];
  const list = h('ol', { class: 'list join-list' });
  const join = textButton('Join and open', () => void joinAndOpen(store, paths), 'primary');
  const render = () => {
    const move = (i: number, by: -1 | 1) => {
      paths = moveItem(paths, i, by);
      render();
    };
    const remove = (i: number) => {
      paths = paths.filter((_, j) => j !== i);
      render();
    };
    list.replaceChildren(
      ...paths.map((path, index) => clipRow({ path, index, count: paths.length, move, remove })),
    );
    join.disabled = paths.length < 2;
  };
  const add = (more: string[]) => {
    paths = [...paths, ...more];
    render();
  };
  const path = input({
    placeholder: '/Users/you/Movies/take2.mov',
    'aria-label': 'Add a clip by path',
  });
  const addPath = textButton('Add', () => {
    if (path.value.trim() !== '') add([path.value.trim()]);
    path.value = '';
  });
  render();
  return h('div', { class: 'join-form' }, [
    dropZone(add, store),
    h('div', { class: 'pair' }, [path, addPath]),
    list,
    join,
  ]);
}
