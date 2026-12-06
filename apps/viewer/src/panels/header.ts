import { el, formatMs } from '../dom.js';
import type { ViewModel } from '../model.js';

function fact(label: string, value: string): HTMLElement {
  return el('div', { className: 'fact' }, [
    el('span', { className: 'fact-label', text: label }),
    el('span', { className: 'fact-value', text: value }),
  ]);
}

function outputDuration(model: ViewModel): string {
  if (model.plan === undefined) return 'plan invalid';
  try {
    const timeline = model.timeline();
    return timeline === undefined ? 'n/a' : formatMs(timeline.durationMs);
  } catch {
    return 'timeline failed';
  }
}

export function renderHeader(model: ViewModel): Node[] {
  const { analysis, plan } = model;
  return [
    el('div', { className: 'brand' }, [
      el('h1', { text: 'Reelsmith viewer' }),
      el('span', { className: 'badge', text: 'Phase 1 · schema v1' }),
    ]),
    el('div', { className: 'facts' }, [
      fact('Plan source', plan?.source.analysisId ?? 'invalid'),
      fact('Analysis', analysis.id),
      fact('Style', plan?.style.id ?? 'n/a'),
      fact('Source length', formatMs(analysis.media.durationMs)),
      fact('Output length', outputDuration(model)),
    ]),
  ];
}
