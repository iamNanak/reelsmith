// Live dev viewer: shows real project output (today the edit plan and analysis contract).
// Each panel renders independently; later phases add stills, masks and the rendered video.
import analysisText from '../../../docs/examples/billboard-analysis.json?raw';
import planText from '../../../docs/examples/billboard-plan.json?raw';
import { el } from './dom.js';
import { buildViewModel, parseAnalysis, type ViewModel } from './model.js';
import { renderHeader } from './panels/header.js';
import { renderIssues } from './panels/issues.js';
import { mountPlanEditor } from './panels/plan-editor.js';
import { renderTimeline } from './panels/timeline.js';
import { renderTranscript } from './panels/transcript.js';
import { safeRender } from './safe-render.js';
import './style.css';

type Panel = (model: ViewModel) => Node[];

const panels: ReadonlyArray<readonly [string, Panel]> = [
  ['header', renderHeader],
  ['issues', renderIssues],
  ['timeline', renderTimeline],
  ['transcript', renderTranscript],
];

function byId(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`Missing #${id} in index.html`);
  return node;
}

function renderAll(text: string): void {
  try {
    const model = buildViewModel(text, parseAnalysis(analysisText));
    for (const [id, panel] of panels) safeRender(byId(id), () => panel(model));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    for (const [id] of panels) {
      byId(id).replaceChildren(
        el('pre', { className: 'panel-error', text: `Model failed: ${message}` }),
      );
    }
  }
}

mountPlanEditor(byId('plan'), { initialText: planText, onChange: renderAll });
renderAll(planText);
