import { canvasSize, type EditPlan, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import type { VisualFrameFn, VisualFrameRequest } from '../ports/visual-frames.port.js';
import { settleFallbacks } from './visual-fallbacks.js';
import { visualRequest } from './visual-request.js';
import { holdSplitsForHook, setUpVisuals, withBeats } from './visual-setup.js';

/** The music's beats reach viz on every visual request (#32); none sends none. */

const { plan, timeline } = billboardExample();
const frames: VisualFrameFn = () => ({ items: [] });
const place = { size: canvasSize('9:16') };
const BEATS = [700, 1300, 1900];

function visual(id: string, startWord: number, layout: Visual['layout'] = 'lower-plate'): Visual {
  return {
    id,
    template: 'counter',
    anchor: { startWord, endWord: startWord },
    layout,
    data: { value: 100 },
    theme: 'style-default',
  };
}

const withVisuals = (visuals: Visual[]): EditPlan => ({ ...plan, visuals });
const beatSetup = (visuals: Visual[], beats: readonly number[] | undefined) =>
  withBeats(setUpVisuals(withVisuals(visuals), timeline, frames), beats);

describe('beats on the visual requests', () => {
  it('puts the beats on every scheduled visual and its viz request', () => {
    const setup = beatSetup([visual('a', 1), visual('b', 5)], BEATS);
    expect(setup.visuals.map((item) => item.beatsMs)).toEqual([BEATS, BEATS]);
    const first = setup.visuals[0];
    if (first === undefined) throw new Error('no visual');
    expect(visualRequest(first, 900, place).beatsMs).toBe(BEATS);
  });

  it('sends none without beats, or with an empty list', () => {
    for (const beats of [undefined, []]) {
      const setup = beatSetup([visual('a', 1)], beats);
      const first = setup.visuals[0];
      if (first === undefined) throw new Error('no visual');
      expect(first).not.toHaveProperty('beatsMs');
      expect(visualRequest(first, 900, place)).not.toHaveProperty('beatsMs');
    }
  });

  it('keeps them when the hook holds a split back', () => {
    const setup = beatSetup([visual('split', 1, 'split'), visual('plate', 5)], BEATS);
    const held = holdSplitsForHook(setup, 900);
    expect(held.visuals.map((item) => item.beatsMs)).toEqual([BEATS, BEATS]);
  });

  it('keeps them when a visual with no room falls back to a split', () => {
    const asked: VisualFrameRequest[] = [];
    const noRoom: VisualFrameFn = (request) => {
      asked.push(request);
      return { items: [], noRoom: true };
    };
    const [item] = beatSetup([visual('a', 1)], BEATS).visuals;
    if (item === undefined) throw new Error('no visual');
    const face = { x: 0, y: 0, width: 10, height: 10 };
    const settled = settleFallbacks([{ ...item, faceBox: face }], noRoom, place);
    expect(settled.fallbacks).toHaveLength(1);
    expect(settled.scheduled[0]?.beatsMs).toBe(BEATS);
    expect(asked[0]?.beatsMs).toBe(BEATS);
  });
});
