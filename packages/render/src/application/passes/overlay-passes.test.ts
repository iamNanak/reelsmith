import { describe, expect, it } from 'vitest';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import type { ScheduledCue } from '../../domain/cue-schedule.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaRegion } from '../../ports/surface.port.js';
import type { PassContext } from './layer-pass.js';
import { CuePass } from './overlay-passes.js';

const SIZE = { width: 8, height: 4 };
const FRAME: RgbaFrame = { ...SIZE, data: new Uint8Array(SIZE.width * SIZE.height * 4) };
const span = { startFrame: 0, durationFrames: 30 };

/** A cue on screen from 0 to 1000 ms that paints `region` while on. */
function cue(region: RgbaRegion | undefined) {
  const schedule: ScheduledCue = {
    markers: { fps: 30, in: span, hold: span, out: span },
    startMs: 0,
    anchorStartMs: 0,
    anchorEndMs: 1000,
    endMs: 2000,
    id: 'c',
    slot: 'featured',
    visibleFromMs: 0,
    visibleToMs: 1000,
  };
  return { key: 'c', schedule, animation: { paint: () => region, dispose: () => undefined } };
}

const box = { x: 0, y: 0, width: 2, height: 2 };
const red: RgbaRegion = { box, data: new Uint8Array(16).fill(255) };

function ctx(atMs: number): PassContext {
  return { index: 0, atMs, view: undefined, marks: { drawnUnderSpeaker: false } };
}

describe('CuePass', () => {
  it('marks the frame when it draws a cue under the speaker', () => {
    const at = ctx(500);
    new CuePass(createFakeSurface(SIZE), [cue(red)]).render(FRAME, at);
    expect(at.marks.drawnUnderSpeaker).toBe(true);
  });

  it('leaves the mark off when no cue is on screen or it paints nothing', () => {
    const off = ctx(1500);
    new CuePass(createFakeSurface(SIZE), [cue(red)]).render(FRAME, off);
    const empty = ctx(500);
    new CuePass(createFakeSurface(SIZE), [cue(undefined)]).render(FRAME, empty);
    expect([off.marks.drawnUnderSpeaker, empty.marks.drawnUnderSpeaker]).toEqual([false, false]);
  });
});
