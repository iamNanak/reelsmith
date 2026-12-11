import { describe, expect, it } from 'vitest';
import { nextPreview, type PreviewEvent, type PreviewState } from './preview-state.js';

const UPDATING: PreviewState = { status: 'stale', message: 'Updating preview…' };
const RENDERING: PreviewState = {
  status: 'suspended',
  suspendedBy: ['render'],
  message: 'Paused while rendering',
};
const HIDDEN: PreviewState = {
  status: 'suspended',
  suspendedBy: ['hidden'],
  message: 'Paused while hidden',
};
const BOTH: PreviewState = {
  status: 'suspended',
  suspendedBy: ['render', 'hidden'],
  message: 'Paused while rendering',
};
const STARVED: PreviewState = { status: 'starved', message: 'Drafting…' };

type Row = [name: string, from: PreviewState, event: PreviewEvent, to: PreviewState];
const table: Row[] = [
  ['draft mode turns it on', { status: 'off' }, { type: 'mode', mode: 'draft' }, UPDATING],
  [
    'a plan error blocks',
    { status: 'ready' },
    { type: 'plan', firstError: 'Word 9 is cut' },
    { status: 'blocked', error: 'Word 9 is cut' },
  ],
  ['a fixed plan unblocks', { status: 'blocked', error: 'x' }, { type: 'plan' }, UPDATING],
  ['an edit makes it stale', { status: 'ready' }, { type: 'edited' }, UPDATING],
  ['an edit does not wake it from off', { status: 'off' }, { type: 'edited' }, { status: 'off' }],
  [
    'stale to drafting',
    UPDATING,
    { type: 'drafting' },
    { status: 'drafting', message: 'Updating preview…' },
  ],
  [
    'a ready window at the playhead',
    UPDATING,
    { type: 'windowReady', atPlayhead: true },
    { status: 'ready' },
  ],
  [
    'a window ahead changes nothing',
    UPDATING,
    { type: 'windowReady', atPlayhead: false },
    UPDATING,
  ],
  ['running dry', { status: 'ready' }, { type: 'starved' }, STARVED],
  ['starved recovers', STARVED, { type: 'windowReady', atPlayhead: true }, { status: 'ready' }],
  ['render pauses it', { status: 'ready' }, { type: 'render', running: true }, RENDERING],
  ['render end resumes', RENDERING, { type: 'render', running: false }, UPDATING],
  ['render end leaves a hidden pause', HIDDEN, { type: 'render', running: false }, HIDDEN],
  ['hidden pauses it', { status: 'ready' }, { type: 'visible', visible: false }, HIDDEN],
  ['visible resumes it', HIDDEN, { type: 'visible', visible: true }, UPDATING],
  ['visible leaves a render pause', RENDERING, { type: 'visible', visible: true }, RENDERING],
  ['hidden while rendering holds both', RENDERING, { type: 'visible', visible: false }, BOTH],
  ['rendering while hidden holds both', HIDDEN, { type: 'render', running: true }, BOTH],
  ['render end while hidden stays paused', BOTH, { type: 'render', running: false }, HIDDEN],
  ['visible while rendering stays paused', BOTH, { type: 'visible', visible: true }, RENDERING],
  ['a second render start changes nothing', BOTH, { type: 'render', running: true }, BOTH],
  [
    'a failure shows its text',
    { status: 'drafting' },
    { type: 'failed', error: 'Install the track in Music & SFX' },
    { status: 'failed', error: 'Install the track in Music & SFX' },
  ],
  [
    'no render_draft',
    { status: 'drafting' },
    { type: 'unavailable' },
    { status: 'failed', error: 'Draft preview unavailable' },
  ],
  ['a failure while paused is ignored', RENDERING, { type: 'failed', error: 'x' }, RENDERING],
  [
    'final mode turns it off',
    { status: 'ready' },
    { type: 'mode', mode: 'final' },
    { status: 'off' },
  ],
  ['raw mode turns it off', RENDERING, { type: 'mode', mode: 'raw' }, { status: 'off' }],
];

describe('nextPreview', () => {
  it.each(table)('%s', (...row) => {
    expect(nextPreview(row[1], row[2])).toEqual(row[3]);
  });

  it('a render that ends while the tab is hidden does not start drafting', () => {
    const events: PreviewEvent[] = [
      { type: 'render', running: true },
      { type: 'visible', visible: false },
      { type: 'render', running: false },
    ];
    const end = events.reduce<PreviewState>(nextPreview, { status: 'ready' });
    expect(end).toEqual(HIDDEN);
    expect(nextPreview(end, { type: 'visible', visible: true })).toEqual(UPDATING);
  });
});
