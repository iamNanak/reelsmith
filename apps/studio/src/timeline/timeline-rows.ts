// Draws the ruler and the track rows for the current plan (DOM only; maths in scale/drag).
import type { PlanIssue } from '@reelsmith/schema';
import { h } from '../ui/dom.js';
import type { Anchor } from '../plan-slots.js';
import { formatTimecode, msToPx, tickStepMs } from './scale.js';
import { TRACKS, type TrackItem } from './tracks.js';

export interface RowsInput {
  readonly items: readonly TrackItem[];
  readonly durationMs: number;
  readonly pxPerMs: number;
  readonly selection: Anchor | undefined;
  readonly selectedItem: string | undefined;
  /** Source ranges removed by cuts: words inside them are drawn struck through. */
  readonly cutRanges: readonly { startMs: number; endMs: number }[];
  /** Words whisper was unsure of that look like names (LIKELY_MISHEARD). */
  readonly unsure?: ReadonlySet<number>;
}

export function drawRuler(durationMs: number, pxPerMs: number): HTMLElement {
  const step = tickStepMs(pxPerMs);
  const ticks: HTMLElement[] = [];
  for (let ms = 0; ms <= durationMs; ms += step) {
    const major = ms % (step * 5) === 0;
    const tick = h(
      'span',
      {
        class: major ? 'tick major' : 'tick',
        style: `transform: translateX(${String(msToPx(ms, pxPerMs))}px)`,
      },
      [
        major || step >= 1000
          ? h('span', { class: 'tick-label', text: formatTimecode(ms).replace(/\.00$/, '') })
          : null,
      ],
    );
    ticks.push(tick);
  }
  return h(
    'div',
    { class: 'tl-ruler', 'data-role': 'ruler', 'aria-label': 'Ruler: click or drag to scrub' },
    ticks,
  );
}

function severity(issues: readonly PlanIssue[]): 'error' | 'warning' | undefined {
  if (issues.some((i) => i.severity === 'error')) return 'error';
  return issues.length > 0 ? 'warning' : undefined;
}

function inCut(item: TrackItem, cuts: RowsInput['cutRanges']): boolean {
  const mid = (item.range.startMs + item.range.endMs) / 2;
  return cuts.some((c) => mid >= c.startMs && mid <= c.endMs);
}

function wordIndex(item: TrackItem): number {
  return Number(item.key.split(':')[1]);
}

function itemClasses(item: TrackItem, input: RowsInput): string {
  const classes = ['tl-item', `tl-${item.editable}`];
  const sev = severity(item.issues);
  if (sev !== undefined) classes.push(`has-${sev}`);
  if (input.selectedItem === item.key) classes.push('is-selected');
  if (item.track === 'words') {
    const i = wordIndex(item);
    const sel = input.selection;
    if (sel !== undefined && i >= sel.startWord && i <= sel.endWord) classes.push('is-selected');
    if (inCut(item, input.cutRanges)) classes.push('is-cut');
    if (input.unsure?.has(i) === true) classes.push('is-unsure');
  }
  return classes.join(' ');
}

export function drawItem(item: TrackItem, input: RowsInput): HTMLElement {
  const left = msToPx(item.range.startMs, input.pxPerMs);
  const width = Math.max(4, msToPx(item.range.endMs - item.range.startMs, input.pxPerMs));
  const tip = [
    `${item.label} · ${formatTimecode(item.range.startMs)}–${formatTimecode(item.range.endMs)}`,
    ...item.issues.map((i) => `${i.severity.toUpperCase()} ${i.code}: ${i.message}`),
  ].join('\n');
  const node = h(
    'div',
    {
      class: itemClasses(item, input),
      'data-key': item.key,
      role: 'button',
      tabindex: item.track === 'words' ? -1 : 0,
      title: tip,
      'aria-label': `${item.track}: ${item.label}`,
      style: `transform: translateX(${String(left)}px); width: ${String(width)}px`,
    },
    [h('span', { class: 'tl-label', text: item.label })],
  );
  if (item.editable === 'range' || item.editable === 'anchor') {
    node.append(
      h('span', { class: 'tl-handle start', 'data-handle': 'start', 'aria-hidden': 'true' }),
    );
    node.append(h('span', { class: 'tl-handle end', 'data-handle': 'end', 'aria-hidden': 'true' }));
  }
  if (item.issues.length > 0)
    node.append(
      h('span', { class: 'tl-badge', text: String(item.issues.length), 'aria-hidden': 'true' }),
    );
  return node;
}

export function drawRows(input: RowsInput): HTMLElement[] {
  return TRACKS.map((track) => {
    const items = input.items.filter((i) => i.track === track.id);
    return h(
      'div',
      { class: 'tl-row', 'data-track': track.id, style: `--c: ${track.color}` },
      items.map((i) => drawItem(i, input)),
    );
  });
}

export function drawLabels(): HTMLElement {
  return h('div', { class: 'tl-labels' }, [
    h('div', { class: 'tl-label-ruler' }),
    ...TRACKS.map((t) =>
      h('div', { class: 'tl-track-name', 'data-track': t.id, style: `--c: ${t.color}` }, [
        h('span', { class: 'dot' }),
        t.label,
      ]),
    ),
  ]);
}
