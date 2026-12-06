import type { Cut, TimeRange } from '@reelsmith/schema';
import { el, formatMs, panelTitle, svg } from '../dom.js';
import type { Timeline, ViewModel } from '../model.js';

const WIDTH = 1000;
const BAR_HEIGHT = 36;
const SOURCE_Y = 24;
const OUTPUT_Y = 120;

/** Both bars share one scale, so the output bar is visibly shorter by what was cut. */
interface Scale {
  readonly x: (ms: number) => number;
}

function rect(range: TimeRange, scale: Scale, attrs: Record<string, string | number>): SVGElement {
  const x = scale.x(range.startMs);
  return svg('rect', { x, width: Math.max(1, scale.x(range.endMs) - x), ...attrs });
}

function title(node: SVGElement, text: string): SVGElement {
  node.append(svg('title', {}, text));
  return node;
}

function sourceBar(model: ViewModel, scale: Scale): SVGElement[] {
  const total = { startMs: 0, endMs: model.analysis.media.durationMs };
  const nodes = [
    svg('text', { x: 0, y: 14, class: 'tl-label' }, `SOURCE · ${formatMs(total.endMs)}`),
    rect(total, scale, { y: SOURCE_Y, height: BAR_HEIGHT, class: 'tl-kept' }),
  ];
  for (const speech of model.analysis.speech) {
    const mark = rect(speech, scale, {
      y: SOURCE_Y + BAR_HEIGHT - 6,
      height: 6,
      class: 'tl-speech',
    });
    nodes.push(title(mark, `speech ${formatMs(speech.startMs)} – ${formatMs(speech.endMs)}`));
  }
  for (const cut of model.plan?.cuts ?? []) nodes.push(...cutMarks(cut, scale));
  return nodes;
}

function cutMarks(cut: Cut, scale: Scale): SVGElement[] {
  const label = `${cut.id} (${cut.reason})`;
  const box = rect(cut.range, scale, { y: SOURCE_Y, height: BAR_HEIGHT, class: 'tl-cut' });
  const centre = (scale.x(cut.range.startMs) + scale.x(cut.range.endMs)) / 2;
  const text = svg(
    'text',
    { x: centre, y: SOURCE_Y + BAR_HEIGHT + 16, class: 'tl-cut-label' },
    label,
  );
  const range = `${formatMs(cut.range.startMs)} – ${formatMs(cut.range.endMs)}`;
  return [title(box, `CUT ${label}: ${range}`), text];
}

function outputBar(timeline: Timeline, scale: Scale): SVGElement[] {
  const nodes = [
    svg(
      'text',
      { x: 0, y: OUTPUT_Y - 10, class: 'tl-label' },
      `OUTPUT · ${formatMs(timeline.durationMs)}`,
    ),
  ];
  timeline.segments.forEach((segment, index) => {
    const length = segment.sourceEndMs - segment.sourceStartMs;
    const range = { startMs: segment.outputStartMs, endMs: segment.outputStartMs + length };
    const cls = index % 2 === 0 ? 'tl-seg-a' : 'tl-seg-b';
    const box = rect(range, scale, { y: OUTPUT_Y, height: BAR_HEIGHT, class: cls });
    const source = `${formatMs(segment.sourceStartMs)} – ${formatMs(segment.sourceEndMs)}`;
    nodes.push(title(box, `segment ${String(index + 1)}: source ${source}`));
    const x = scale.x(range.startMs) + 4;
    nodes.push(
      svg('text', { x, y: OUTPUT_Y + 23, class: 'tl-seg-label' }, `#${String(index + 1)}`),
    );
  });
  return nodes;
}

function legend(): HTMLElement {
  const item = (cls: string, text: string): HTMLElement =>
    el('span', { className: 'legend-item' }, [
      el('span', { className: `swatch ${cls}` }),
      el('span', { text }),
    ]);
  return el('div', { className: 'legend' }, [
    item('sw-kept', 'kept source'),
    item('sw-cut', 'cut (labelled with id and reason)'),
    item('sw-speech', 'speech detected'),
    item('sw-seg', 'output segments, end to end'),
  ]);
}

export function renderTimeline(model: ViewModel): Node[] {
  const head = panelTitle('timeline-title', 'Timeline');
  const timeline = model.timeline();
  if (timeline === undefined) {
    return [
      head,
      el('p', { className: 'muted', text: 'Fix the plan errors to see the timeline.' }),
    ];
  }
  const scale: Scale = { x: (ms) => (ms / model.analysis.media.durationMs) * WIDTH };
  const chart = svg('svg', { viewBox: `0 -2 ${String(WIDTH)} 170`, class: 'tl', role: 'img' });
  chart.setAttribute('aria-label', 'Source clip with cuts, and the output timeline');
  chart.append(...sourceBar(model, scale), ...outputBar(timeline, scale));
  return [head, chart, legend()];
}
