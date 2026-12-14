// The "Pick a moment" screen: a source longer than one reel cannot become one whole-video plan,
// so the person finds clips in it (find_clips) and opens one (clip_to_plan) in the editor.
// It reuses the Clips tab's controls and list; their results stay for the Clips tab later.
import { clipsTab, forgetOtherClips } from './inspector/clips-tab.js';
import { backToStart, pickHost, sourceSummary } from './pick-model.js';
import { follow, type Store } from './store.js';
import { h } from './ui/dom.js';
import { textButton } from './ui/icons.js';

interface PickHooks {
  readonly startRender: () => void;
  /** Runs once a picked clip opened in the editor (loads its producer state). */
  readonly afterOpen: () => void;
}

function header(store: Store): HTMLElement[] {
  const { analysis, sourceTitle } = store.get();
  const back = textButton('Back', () => {
    backToStart(store);
  });
  back.classList.add('pick-back');
  return [
    back,
    h('h1', { text: 'Pick a moment' }),
    h('p', {
      class: 'mono muted',
      text: analysis === undefined ? '' : sourceSummary(analysis, sourceTitle),
    }),
    h('p', {
      class: 'muted',
      text: 'This video is longer than 3 minutes, too long for one reel. Find its best clips and open one.',
    }),
  ];
}

export function createPickMoments(store: Store, hooks: PickHooks) {
  const card = h('div', { class: 'empty-card pick-card' });
  const element = h(
    'section',
    { class: 'empty pick', 'aria-label': 'Pick a moment', hidden: true },
    [card],
  );
  const host = pickHost(store, hooks);
  // The source this visit started with. Opening a clip swaps in the clip's own analysis while
  // still picking; its found list must stay, so only a new visit forgets other sources' clips.
  let visit: string | undefined;
  const draw = (): void => {
    const { phase, analysis } = store.get();
    element.hidden = phase !== 'picking';
    if (phase !== 'picking' || analysis === undefined) {
      visit = undefined;
      return;
    }
    if (visit === undefined) {
      visit = analysis.id;
      forgetOtherClips(visit);
    }
    card.replaceChildren(...header(store), ...clipsTab(host));
  };
  follow(store, (s) => [s.phase, s.analysis, s.panelTick], draw);
  draw();
  return { element };
}
