// Camera moves: punch-in and zoom over a span, punch and hit accents on one stressed word.
import { ACCENT_SCALES, type CameraMove } from '@reelsmith/schema';
import { nextId } from '../plan-slots.js';
import { field, h, input, section, select } from '../ui/dom.js';
import { iconButton, textButton } from '../ui/icons.js';
import { autoMotionSection } from './camera-auto.js';
import {
  anchorOrPlayhead,
  emptyNote,
  listRow,
  numberValue,
  one,
  rangeText,
  selectionNote,
  type InspectorCtx,
} from './context.js';

const KINDS = [
  { value: 'punch-in', label: 'Punch-in (span)' },
  { value: 'zoom', label: 'Zoom (span)' },
  { value: 'punch', label: 'Punch (accent on a word)' },
  { value: 'hit', label: 'Hit (accent on a word)' },
];
const TARGETS = [
  { value: 'face', label: 'Face' },
  { value: 'center', label: 'Centre' },
  { value: 'point', label: 'Point (x, y)' },
];
const ACCENT_MS = 600;
const KIND_HINT = `Accents: scale punch ${String(ACCENT_SCALES.punch.min)}–${String(ACCENT_SCALES.punch.max)}, hit ${String(ACCENT_SCALES.hit.min)}–${String(ACCENT_SCALES.hit.max)}; at most three, 1 s apart.`;

interface MoveForm {
  readonly kind: HTMLSelectElement;
  readonly target: HTMLSelectElement;
  readonly x: HTMLInputElement;
  readonly y: HTMLInputElement;
  readonly scale: HTMLInputElement;
}

const UNIT = { type: 'number', min: 0, max: 1, step: 0.05 } as const;

function moveForm(): MoveForm {
  return {
    kind: select(KINDS, 'punch-in'),
    target: select(TARGETS, 'face'),
    x: input({ ...UNIT, value: 0.5, 'aria-label': 'Target x (0–1)' }),
    y: input({ ...UNIT, value: 0.4, 'aria-label': 'Target y (0–1)' }),
    scale: input({
      type: 'number',
      min: 1,
      max: 2,
      step: 0.01,
      placeholder: 'Default for the kind',
    }),
  };
}

function movesList(ctx: InspectorCtx, moves: readonly CameraMove[]): HTMLElement {
  if (moves.length === 0)
    return emptyNote('No camera moves. Drag a move’s edges on the timeline to retime it.');
  return h(
    'ul',
    { class: 'list' },
    moves.map((m) => moveRow(ctx, m)),
  );
}

export function cameraTab(ctx: InspectorCtx): HTMLElement[] {
  const moves = ctx.state.plan?.camera?.moves ?? [];
  const f = moveForm();
  const add = () => {
    const move = newMove(ctx, f);
    if (move !== undefined)
      void ctx.edit(one('add_camera_move', { move }, `Add a ${f.kind.value}`));
  };
  return [
    autoMotionSection(ctx),
    section('Add a camera move', [
      selectionNote(ctx.state),
      field('Kind', f.kind, KIND_HINT),
      field('Target', f.target),
      h('div', { class: 'pair' }, [f.x, f.y]),
      field('Scale', f.scale),
      textButton('Add move', add, 'primary'),
    ]),
    section(`Moves (${String(moves.length)})`, [movesList(ctx, moves)]),
  ];
}

function targetOf(f: MoveForm): 'face' | { x: number; y: number } {
  if (f.target.value === 'face') return 'face';
  if (f.target.value === 'center') return { x: 0.5, y: 0.5 };
  return { x: Number(f.x.value), y: Number(f.y.value) };
}

/** The selection's time range; accents last ACCENT_MS from the first word. */
function moveRange(
  ctx: InspectorCtx,
  accent: boolean,
): { startMs: number; endMs: number } | undefined {
  const sel = anchorOrPlayhead(ctx);
  if (sel === undefined) return undefined;
  const words = ctx.state.analysis?.transcript.words ?? [];
  const first = words[sel.startWord];
  const last = words[sel.endWord];
  if (first === undefined || last === undefined) return undefined;
  return {
    startMs: first.range.startMs,
    endMs: accent ? first.range.startMs + ACCENT_MS : last.range.endMs,
  };
}

function newMove(ctx: InspectorCtx, f: MoveForm): Record<string, unknown> | undefined {
  const range = moveRange(ctx, f.kind.value === 'punch' || f.kind.value === 'hit');
  if (range === undefined) return undefined;
  const id = nextId(
    'cam',
    (ctx.state.plan?.camera?.moves ?? []).map((m) => m.id),
  );
  const move: Record<string, unknown> = { id, range, kind: f.kind.value, target: targetOf(f) };
  const scale = numberValue(f.scale);
  if (scale !== undefined) move['scale'] = scale;
  return move;
}

function moveRow(ctx: InspectorCtx, move: CameraMove): HTMLElement {
  const target =
    move.target === 'face' ? 'face' : `(${move.target.x.toFixed(2)}, ${move.target.y.toFixed(2)})`;
  const remove = () =>
    void ctx.edit(one('remove_camera_move', { id: move.id }, `Remove ${move.kind}`));
  return listRow(
    [
      h('strong', { text: `${move.kind} ×${move.scale.toFixed(2)}` }),
      h('span', { class: 'mono', text: rangeText(move.range) }),
      h('span', { class: 'muted', text: `on ${target}` }),
    ],
    [iconButton({ icon: 'trash', label: `Remove ${move.id}`, onClick: remove })],
  );
}
