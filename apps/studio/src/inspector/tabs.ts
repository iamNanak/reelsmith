// The bottom tool bar (VN-style tabs) and the right-hand inspector each tab opens.
import { animate } from 'motion';
import type { StudioState, TabId } from '../store.js';
import { h } from '../ui/dom.js';
import { icon, type IconName } from '../ui/icons.js';
import { SPRING, enterFrom, pressFeedback, prefersReducedMotion } from '../ui/motion.js';
import { brandTab } from '../producer/brand-tab.js';
import { producerTab } from '../producer/producer-tab.js';
import { versionsTab } from '../producer/versions-tab.js';
import { audioTab } from './audio-tab.js';
import { brollTab } from './broll-tab.js';
import { cameraTab } from './camera-tab.js';
import { canvasTab } from './canvas-tab.js';
import { clipsTab } from './clips-tab.js';
import type { InspectorCtx } from './context.js';
import { editTab } from './edit-tab.js';
import { exportTab } from './export-tab.js';
import { featuredTab } from './featured-tab.js';
import { scrollAfter } from './form-rules.js';
import { lookTab } from './look-tab.js';
import { researchTab } from './research-tab.js';
import { skillsTab } from './skills-tab.js';
import { textTab } from './text-tab.js';
import { visualsTab } from './visuals-tab.js';

interface TabDef {
  readonly id: TabId;
  readonly label: string;
  readonly icon: IconName;
  readonly panel: (ctx: InspectorCtx) => HTMLElement[];
}

export const TABS: readonly TabDef[] = [
  { id: 'producer', label: 'Producer', icon: 'producer', panel: producerTab },
  { id: 'edit', label: 'Edit', icon: 'cut', panel: editTab },
  { id: 'text', label: 'Text', icon: 'captions', panel: textTab },
  { id: 'featured', label: 'Featured', icon: 'star', panel: featuredTab },
  { id: 'camera', label: 'Camera', icon: 'camera', panel: cameraTab },
  { id: 'look', label: 'Look', icon: 'grade', panel: lookTab },
  { id: 'visuals', label: 'Visuals', icon: 'visuals', panel: visualsTab },
  { id: 'broll', label: 'B-roll', icon: 'broll', panel: brollTab },
  { id: 'research', label: 'Research', icon: 'search', panel: researchTab },
  { id: 'audio', label: 'Music & SFX', icon: 'music', panel: audioTab },
  { id: 'canvas', label: 'Canvas', icon: 'canvas', panel: canvasTab },
  { id: 'brand', label: 'Brand', icon: 'brand', panel: brandTab },
  { id: 'clips', label: 'Clips', icon: 'clips', panel: clipsTab },
  { id: 'versions', label: 'Versions', icon: 'versions', panel: versionsTab },
  { id: 'export', label: 'Export', icon: 'download', panel: exportTab },
  { id: 'skills', label: 'Skills', icon: 'skills', panel: skillsTab },
];

function tabButton(tab: TabDef, req: { index: number; onSelect: (tab: TabId) => void }) {
  const button = h(
    'button',
    {
      type: 'button',
      role: 'tab',
      class: 'tab',
      id: `tab-${tab.id}`,
      'aria-controls': 'inspector',
      'data-tip': req.index < 9 ? `${tab.label} (${String(req.index + 1)})` : tab.label,
      'aria-label': tab.label,
    },
    [icon(tab.icon, 20), h('span', { text: tab.label })],
  );
  button.addEventListener('click', () => {
    req.onSelect(tab.id);
  });
  pressFeedback(button);
  return button;
}

/** The indicator is 1 px wide and scaled, so only its transform animates. */
function moveIndicator(indicator: HTMLElement, button: HTMLElement): void {
  const target = { x: button.offsetLeft, scaleX: button.offsetWidth };
  if (prefersReducedMotion()) {
    indicator.style.transform = `translateX(${String(target.x)}px) scaleX(${String(target.scaleX)})`;
    return;
  }
  animate(indicator, target, SPRING);
}

export function createToolbar(onSelect: (tab: TabId) => void) {
  const indicator = h('span', { class: 'tab-indicator', 'aria-hidden': 'true' });
  const buttons = TABS.map((tab, index) => tabButton(tab, { index, onSelect }));
  const element = h('nav', { class: 'toolbar', role: 'tablist', 'aria-label': 'Tools' }, [
    ...buttons,
    indicator,
  ]);
  return {
    element,
    select: (active: TabId) => {
      const button = buttons.find((b) => b.id === `tab-${active}`);
      for (const b of buttons) b.setAttribute('aria-selected', String(b === button));
      if (button !== undefined) moveIndicator(indicator, button);
    },
  };
}

export function createInspector() {
  const title = h('h2', { class: 'insp-title' });
  const body = h('div', { class: 'insp-body' });
  const element = h('aside', { class: 'inspector', id: 'inspector', role: 'tabpanel' }, [
    title,
    body,
  ]);
  let lastTab: TabId | undefined;
  return {
    element,
    render: (state: StudioState, ctx: InspectorCtx) => {
      const tab = TABS.find((t) => t.id === state.tab) ?? TABS[0];
      if (tab === undefined) return;
      title.replaceChildren(icon(tab.icon, 18), h('span', { text: tab.label }));
      element.setAttribute('aria-labelledby', `tab-${tab.id}`);
      // The aside scrolls, not the body: emptying the body resets it, so put it back after.
      const scrollTop = element.scrollTop;
      body.replaceChildren(...(state.plan === undefined ? [] : tab.panel(ctx)));
      element.scrollTop = scrollAfter({ from: lastTab, to: tab.id, scrollTop });
      if (lastTab !== tab.id) {
        const from =
          TABS.findIndex((t) => t.id === lastTab) < TABS.findIndex((t) => t.id === tab.id)
            ? 24
            : -24;
        enterFrom(body, lastTab === undefined ? 0 : from);
      }
      lastTab = tab.id;
    },
  };
}
