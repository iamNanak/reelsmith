// Auto motion (revise op auto_motion): camera moves on the face plus CC0 whooshes and hits
// snapped to the music's beats, in one undoable step; "Remove auto moves" takes only those off.
import { h, section } from '../ui/dom.js';
import { textButton } from '../ui/icons.js';
import type { InspectorCtx } from './context.js';
import { autoItems, removeAutoEdit } from './feature-model.js';
import { noteList, refresh, segmented } from './panel-kit.js';

type Intensity = 'subtle' | 'normal' | 'punchy';

const INTENSITIES: readonly { value: Intensity; label: string; hint: string }[] = [
  { value: 'subtle', label: 'Subtle', hint: 'Few, gentle moves' },
  { value: 'normal', label: 'Normal', hint: 'A move every few lines' },
  { value: 'punchy', label: 'Punchy', hint: 'More moves and hits' },
];

let intensity: Intensity = 'normal';

export function autoMotionSection(ctx: InspectorCtx): HTMLElement {
  const { moves, sounds } = autoItems(ctx.state.plan);
  const has = moves.length + sounds.length > 0;
  const apply = () =>
    void ctx.edit({
      commands: [{ op: 'auto_motion', intensity }],
      description: `Auto motion (${intensity})`,
    });
  return section('Auto motion', [
    h('p', {
      class: 'hint',
      text: 'Adds camera moves on your face and whoosh / hit sounds, on the music’s beat when there is music. Your own moves stay.',
    }),
    segmented({
      label: 'How strong',
      options: INTENSITIES,
      value: intensity,
      onChange: (value) => {
        intensity = value;
        refresh(ctx.store);
      },
    }),
    h('div', { class: 'btn-row' }, [
      textButton(has ? 'Redo auto motion' : 'Add auto motion', apply, 'primary'),
      has
        ? textButton('Remove auto moves', () => void ctx.edit(removeAutoEdit(ctx.state.plan)))
        : null,
    ]),
    has
      ? noteList([
          `${String(moves.length)} camera moves and ${String(sounds.length)} sound hits are automatic; they show on the Camera and SFX tracks.`,
        ])
      : null,
  ]);
}
