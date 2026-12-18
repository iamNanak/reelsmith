import { describe, expect, it } from 'vitest';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import { FootagePass, SpeakerPass } from './footage-passes.js';
import type { PassContext } from './layer-pass.js';

const SIZE = { width: 8, height: 4 };

/** A soft mask: alpha steps across the frame, so edges are partly transparent. */
function masked(): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([i % 251, (i * 3) % 256, 77, (i * 9) % 256], i);
  return { ...SIZE, data };
}

function opaque(): RgbaFrame {
  const frame = masked();
  for (let i = 3; i < frame.data.length; i += 4) frame.data[i] = 255;
  return frame;
}

function ctx(extra: Partial<PassContext> = {}): PassContext {
  return { index: 0, atMs: 0, view: undefined, marks: { drawnUnderSpeaker: false }, ...extra };
}

function setup(maskReady = true, skipOverOwnFootage = true) {
  const surface = createFakeSurface(SIZE);
  return { surface, speaker: new SpeakerPass(surface, { maskReady, skipOverOwnFootage }) };
}

describe('SpeakerPass', () => {
  it('skips the redraw when nothing was drawn under the speaker and there is no camera', () => {
    const { surface, speaker } = setup();
    speaker.render(masked(), ctx());
    expect(surface.calls).toEqual([]);
    expect(speaker.maskMisses).toBe(0);
  });

  it('draws over its own footage where the build blends inexactly (skip off)', () => {
    const { surface, speaker } = setup(true, false);
    speaker.render(masked(), ctx());
    expect(surface.calls).toEqual(['masked']);
  });

  it('draws over a cue or behind-speaker visual drawn this frame', () => {
    const { surface, speaker } = setup();
    speaker.render(masked(), ctx({ marks: { drawnUnderSpeaker: true } }));
    expect(surface.calls).toEqual(['masked']);
  });

  it('draws through a camera view even when nothing was drawn under it', () => {
    const { surface, speaker } = setup();
    speaker.render(masked(), ctx({ view: { x: 0, y: 0, width: 4, height: 2 } }));
    expect(surface.calls).toEqual(['masked+camera']);
  });

  it('still counts a frame with no mask as a miss when it skips', () => {
    const { surface, speaker } = setup();
    speaker.render(opaque(), ctx());
    speaker.render(opaque(), ctx({ marks: { drawnUnderSpeaker: true } }));
    expect(surface.calls).toEqual([]);
    expect(speaker.maskMisses).toBe(2);
  });

  it('leaves the same bytes as drawing it (the skip is a no-op)', () => {
    const frame = masked();
    const drawn = createFakeSurface(SIZE);
    drawn.drawFrame(frame);
    drawn.drawMasked(frame);
    const { surface, speaker } = setup();
    new FootagePass(surface).render(frame, ctx());
    speaker.render(frame, ctx());
    expect(surface.read()).toEqual(drawn.read());
  });

  it('clears instead of the footage, and skips the speaker, while a B-roll covers the frame', () => {
    const { surface, speaker } = setup(true, false);
    const covered = ctx({ broll: { hidesBackCues: true, coversFrame: true, split: false } });
    new FootagePass(surface).render(masked(), covered);
    speaker.render(opaque(), covered);
    expect(surface.calls).toEqual(['clear']);
    expect(speaker.maskMisses).toBe(0);
    const showing = ctx({ broll: { hidesBackCues: true, coversFrame: false, split: false } });
    new FootagePass(surface).render(masked(), showing);
    expect(surface.calls).toEqual(['clear', 'frame']);
  });
});

describe('a stage', () => {
  const look = { blurPx: 8, darken: 0.4 };
  const view = { x: -4, y: -4, width: 16, height: 8 };
  const picture = { width: 2, height: 2, data: new Uint8Array(16).fill(200) };

  it('stands the speaker on plain white by default', () => {
    const { surface } = setup();
    new FootagePass(surface).render(
      masked(),
      ctx({ stage: { view, blur: false, backdrop: undefined, look } }),
    );
    expect(surface.calls).toEqual(['clear', 'image']);
    expect([...surface.read().subarray(0, 4)]).toEqual([255, 255, 255, 255]);
  });

  it('blurs (opt-in) the speaker’s own frame behind them and draws them through the stage view', () => {
    const { surface, speaker } = setup(true, true);
    const blurred: unknown[] = [];
    const withBlur = {
      ...surface,
      drawBlurredFrame: (_: RgbaFrame, l: unknown) => blurred.push(l),
    };
    const onStage = ctx({ stage: { view, blur: true, backdrop: undefined, look } });
    new FootagePass(withBlur).render(masked(), onStage);
    speaker.render(masked(), onStage);
    expect(blurred).toEqual([look]);
    // Drawn even with nothing under it and no camera: the speaker moved off their footage.
    expect(surface.calls).toEqual(['masked+camera']);
  });

  it('draws a blurred picture over the whole frame when the stage has one', () => {
    const { surface } = setup();
    new FootagePass(surface).render(
      masked(),
      ctx({ stage: { view, blur: true, backdrop: picture, look } }),
    );
    expect(surface.calls).toEqual(['clear', 'image']);
  });

  it('leaves the backdrop black on a surface that cannot blur', () => {
    const { surface } = setup();
    new FootagePass(surface).render(
      masked(),
      ctx({ stage: { view, blur: true, backdrop: undefined, look } }),
    );
    expect(surface.calls).toEqual(['clear']);
  });

  it('gives way to a split', () => {
    const { surface, speaker } = setup();
    const stage = { view, blur: true, backdrop: picture, look };
    const split = ctx({ stage, split: { srcY: 0, destY: 0, height: 2 } });
    new FootagePass(surface).render(masked(), split);
    speaker.render(masked(), split);
    expect(surface.calls).toEqual(['clear', 'band']);
  });
});

describe('a face-circle', () => {
  const faceCircle = {
    circle: { x: 2, y: 1, width: 2, height: 2 },
    src: { x: 0, y: 0, width: 4, height: 4 },
    boardBottom: 0,
  };

  it('clears instead of the footage and skips the speaker (viz draws the backdrop)', () => {
    const { surface, speaker } = setup(true, false);
    const on = ctx({ faceCircle, marks: { drawnUnderSpeaker: true } });
    new FootagePass(surface).render(masked(), on);
    speaker.render(opaque(), on);
    expect(surface.calls).toEqual(['clear']);
    expect(speaker.maskMisses).toBe(0);
  });
});
