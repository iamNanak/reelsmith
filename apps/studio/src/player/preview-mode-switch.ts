// The Draft / Final / Raw radio group under the preview, bound to `store.previewMode`.
import { segmented } from '../inspector/panel-kit.js';
import { watch, type Store } from '../store.js';
import { h } from '../ui/dom.js';
import { choosePreviewMode, PREVIEW_MODES } from './preview-mode.js';

/** Redrawn when the mode changes elsewhere (e.g. a finished render switches to Final). */
export function previewModeSwitch(store: Store): HTMLElement {
  const holder = h('div', { class: 'preview-mode' });
  watch(
    store,
    (s) => s.previewMode,
    (mode) => {
      holder.replaceChildren(
        segmented({
          label: 'Preview',
          options: PREVIEW_MODES,
          value: mode,
          onChange: (next) => {
            choosePreviewMode(store, next);
          },
        }),
      );
    },
  );
  return holder;
}
