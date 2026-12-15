// Composes the studio: top bar, problems, preview, inspector, timeline and tool bar, and wires
// them to the store. Each region re-renders only when its slice of the state changes.
import { applyEdit, openClip, replacePlan, step, toast } from './actions.js';
import { api } from './api.js';
import { cutAtEdit } from './commands.js';
import type { InspectorCtx } from './inspector/context.js';
import { TABS, createInspector, createToolbar } from './inspector/tabs.js';
import { bindKeys } from './keyboard.js';
import { openedPhase, rememberOpenClip, resumeLastClip } from './last-clip.js';
import { cancelLink, type LinkResult } from './link-jobs.js';
import { openLink, resumeOpenLink } from './link-open.js';
import { createPickMoments } from './pick-moments.js';
import { syncPlayer } from './player-sync.js';
import { createPlayer, type Player } from './player/player.js';
import { loadPreviewMode } from './player/preview-mode.js';
import { previewModeSwitch } from './player/preview-mode-switch.js';
import { createRenderProgress } from './player/render-progress.js';
import { startDraftController } from './preview/draft-controller.js';
import { createProblems } from './problems.js';
import { cancelRender, startRender } from './render-actions.js';
import { loadRenderOptions } from './render-options.js';
import { createEmptyState, createTopbar, type ShellHooks } from './shell.js';
import { resumeInstalls } from './install-jobs.js';
import { createStore, initialState, watch, type Store } from './store.js';
import { onItemClick, pickIssue, retime } from './timeline-hooks.js';
import { createTimeline, type TimelineView } from './timeline/timeline-view.js';
import { h } from './ui/dom.js';
import { createToast } from './ui/toast.js';
import { commentOnSelection } from './producer/comment-box.js';
import { joinForm } from './producer/join-form.js';
import { afterOpen } from './producer/producer-actions.js';

/** Opens a file: analyse, then a plan (or Pick a moment for a long source). */
function openPath(store: Store, path: string, title?: string): Promise<void> {
  return openClip(store, () => api.open(path), title).then(() => afterOpen(store));
}

/** Opens a downloaded video with its title. */
const openDownload = (store: Store) => (result: LinkResult) =>
  openPath(store, result.path, result.title);

function shellHooks(store: Store): ShellHooks {
  return {
    undo: () => void step(store, 'undo'),
    redo: () => void step(store, 'redo'),
    render: () => void startRender(store),
    open: (path) => void openPath(store, path),
    openLink: (req) => void openLink(store, { req, open: openDownload(store) }),
    cancelLink: () => void cancelLink(store),
    reconnectLink: () => void resumeOpenLink(store, openDownload(store)),
    story: (req) =>
      void openClip(store, () => api.story(req.title === '' ? { script: req.script } : req)),
    toast: (text) => {
      toast(store, text);
    },
  };
}

/** Remembers the open clip and reopens it after a reload, through the same path as an open. */
function resumeClip(store: Store): void {
  rememberOpenClip(store);
  void resumeLastClip({
    // The bridge answers an unknown id with an error status, which `request` throws.
    exists: (id) => api.analysis(id).then(() => true),
    open: async (analysisId) => {
      // The user opened a clip while we checked the saved one: theirs wins.
      if (store.get().phase !== 'empty') return true;
      await openClip(store, () => Promise.resolve({ ok: true, analysisId }));
      if (!openedPhase(store.get().phase)) return false;
      void afterOpen(store);
      return true;
    },
  });
}

function previewWithProgress(store: Store): { player: Player } {
  const player = createPlayer({ controlsExtra: previewModeSwitch(store) });
  const strip = h('div', { class: 'film-strip', hidden: true, 'aria-hidden': 'true' });
  player.element.insertBefore(strip, player.element.lastChild);
  const progress = createRenderProgress({
    frame: player.frame,
    strip,
    onCancel: () => void cancelRender(store),
  });
  syncPlayer({ store, player, progress });
  startDraftController({ store, player });
  return { player };
}

function timelineFor(store: Store, player: Player): TimelineView {
  const timeline = createTimeline({
    seek: (ms) => {
      player.seekSource(ms);
    },
    commit: (item, range) => retime(store, item, range),
    itemClick: (item, event, node) => {
      onItemClick({ store, player, item, event, node });
    },
    comment: () => {
      commentOnSelection(store, player.sourceMs());
    },
  });
  player.onTime((ms) => {
    timeline.setPlayhead(ms);
  });
  watch(
    store,
    (s) => [s.plan, s.issues, s.selection, s.selectedItem, s.analysis, s.segments, s.assets],
    () => {
      timeline.render(store.get());
    },
  );
  return timeline;
}

function inspectorCtx(store: Store, req: { player: Player; hooks: ShellHooks }): InspectorCtx {
  return {
    state: store.get(),
    store,
    edit: (edit) => applyEdit(store, edit),
    replace: (change, label) => replacePlan(store, change, label),
    playheadMs: () => req.player.sourceMs(),
    startRender: req.hooks.render,
    renderAgain: () => void startRender(store, { again: true }),
  };
}

const inspected = (s: ReturnType<Store['get']>) => [
  s.plan,
  s.tab,
  s.assets,
  s.selection,
  s.render.status,
  s.previewCanvas,
  s.lastChanges,
  s.comments,
  s.versions,
  s.brandKit,
  s.learned,
  s.planId,
  s.panelTick,
  s.renderOptions,
  s.render.jobId,
  s.issues,
];

function editorRegions(store: Store, req: { player: Player; hooks: ShellHooks }) {
  const inspector = createInspector();
  const toolbar = createToolbar((tab) => {
    store.set({ tab });
  });
  const problems = createProblems(
    (issue) => {
      pickIssue(store, issue);
    },
    (edit) => void applyEdit(store, edit),
  );
  watch(
    store,
    (s) => s.analysis?.id,
    () => void loadRenderOptions(store),
  );
  watch(store, inspected, () => {
    inspector.render(store.get(), inspectorCtx(store, req));
  });
  watch(
    store,
    (s) => [s.issues, s.history, s.lastChanges, s.render.warnings],
    () => {
      problems.render(store.get());
    },
  );
  watch(
    store,
    (s) => s.tab,
    (tab) => {
      requestAnimationFrame(() => {
        toolbar.select(tab);
      });
    },
  );
  return { inspector, toolbar, problems };
}

function bindStudioKeys(
  store: Store,
  req: { player: Player; timeline: TimelineView; hooks: ShellHooks },
): void {
  const { player, hooks } = req;
  const cutAtPlayhead = () => {
    const { plan, analysis } = store.get();
    if (plan === undefined || analysis === undefined) return;
    void applyEdit(store, cutAtEdit(plan, analysis.transcript.words, player.sourceMs()));
  };
  bindKeys({
    toggle: () => {
      player.toggle();
    },
    shuttle: (rate) => {
      player.setRate(rate);
    },
    step: (n) => {
      player.stepFrames(n);
    },
    cutAtPlayhead,
    comment: () => {
      commentOnSelection(store, player.sourceMs());
    },
    undo: hooks.undo,
    redo: hooks.redo,
    render: hooks.render,
    tab: (i) => {
      const tab = TABS[i];
      if (tab !== undefined) store.set({ tab: tab.id });
    },
    zoom: (f) => {
      req.timeline.zoom(f);
    },
  });
}

/** The start screen (open, link, join, story) and the "Pick a moment" screen for long sources. */
function startScreens(store: Store, hooks: ShellHooks) {
  const joinMany = h('details', { class: 'story' }, [
    h('summary', { text: 'Or join several clips into one edit' }),
    joinForm(store),
  ]);
  const empty = createEmptyState(hooks, joinMany);
  const pick = createPickMoments(store, {
    startRender: hooks.render,
    afterOpen: () => void afterOpen(store),
  });
  return { render: empty.render, elements: [empty.element, pick.element] };
}

/** A download saved before a reload takes the start screen first; resumeClip then backs off. */
function resumeWork(store: Store): void {
  void resumeOpenLink(store, openDownload(store));
  resumeClip(store);
}

export function mountStudio(root: HTMLElement): Store {
  const store = createStore({ ...initialState, previewMode: loadPreviewMode() });
  resumeInstalls(store);
  const hooks = shellHooks(store);
  const { player } = previewWithProgress(store);
  const timeline = timelineFor(store, player);
  const { inspector, toolbar, problems } = editorRegions(store, { player, hooks });
  const topbar = createTopbar(hooks);
  const start = startScreens(store, hooks);
  const stage = h('div', { class: 'stage' }, [
    problems.element,
    h('main', { class: 'preview' }, [player.element]),
    inspector.element,
  ]);
  const editor = h('div', { class: 'editor', hidden: true }, [
    stage,
    timeline.element,
    toolbar.element,
  ]);
  root.replaceChildren(
    h('div', { class: 'studio' }, [topbar.element, editor, ...start.elements, createToast(store)]),
  );
  watch(
    store,
    (s) => s,
    (s) => {
      topbar.render(s);
      start.render(s);
      editor.hidden = s.phase !== 'ready';
    },
  );
  bindStudioKeys(store, { player, timeline, hooks });
  resumeWork(store);
  return store;
}
