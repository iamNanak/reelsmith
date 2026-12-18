import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import { createFakePainter } from '../../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import type { CaptionLayout } from '../../domain/caption-layout.js';
import type { CaptionPage } from '../../domain/caption-pages.js';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from '../../domain/caption-paint.js';
import type { CaptionUnit } from '../../domain/caption-units.js';
import { frameLayout } from '../../domain/frame-layout.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaRegion } from '../../ports/surface.port.js';
import type { PassContext } from './layer-pass.js';
import { CaptionPass } from './overlay-passes.js';

function ctx(atMs: number): PassContext {
  return { index: 0, atMs, view: undefined, marks: { drawnUnderSpeaker: false } };
}

const NINE_SIXTEEN = canvasSize('9:16');
const word: CaptionUnit = {
  words: [0],
  text: 'TELLS',
  emphasis: false,
  startMs: 0,
  endMs: 1000,
  highlightEndMs: 1000,
};
const page: CaptionPage = { lines: [[word]], startMs: 0, endMs: 1000 };
const layout: CaptionLayout = {
  fontPx: 88,
  metrics: { ascent: 100, capHeight: 70, descent: 10 },
  issues: [],
  lines: [{ width: 300, pieces: [{ unit: word, text: 'TELLS', x: 0, width: 300 }] }],
};

describe('CaptionPass scrim', () => {
  const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), DEFAULT_CAPTION_DESIGN);
  const footage = (grey: number): RgbaFrame => ({
    ...NINE_SIXTEEN,
    data: new Uint8Array(NINE_SIXTEEN.width * NINE_SIXTEEN.height * 4).fill(grey),
  });

  function calls(frame: RgbaFrame, scrim?: boolean): string[] {
    const surface = createFakeSurface(NINE_SIXTEEN);
    const input = { surface, painter: createFakePainter(NINE_SIXTEEN), pages: [page], look };
    const rate = { num: 30, den: 1 };
    const pass = new CaptionPass({
      ...input,
      layouts: [layout],
      rate,
      ...(scrim === undefined ? {} : { scrim }),
    });
    pass.render(frame, ctx(0));
    pass.render(frame, ctx(500));
    return surface.calls;
  }

  it('backs a page over bright footage, under the caption on every frame', () => {
    expect(calls(footage(240))).toEqual(['layer', 'layer', 'layer', 'layer']);
  });

  it('draws no scrim over dark footage, or when turned off', () => {
    expect(calls(footage(20))).toEqual(['layer', 'layer']);
    expect(calls(footage(240), false)).toEqual(['layer', 'layer']);
  });
});

describe('CaptionPass on white', () => {
  const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), DEFAULT_CAPTION_DESIGN);
  const dark: RgbaFrame = {
    ...NINE_SIXTEEN,
    data: new Uint8Array(NINE_SIXTEEN.width * NINE_SIXTEEN.height * 4).fill(20),
  };

  function layers(at: { white?: boolean; headTopY?: number; circleY?: number }): RgbaRegion[] {
    const surface = createFakeSurface(NINE_SIXTEEN);
    const drawn: RgbaRegion[] = [];
    const spy = { ...surface, drawLayer: (r: RgbaRegion) => drawn.push(r) };
    const pass = new CaptionPass({
      surface: spy,
      painter: createFakePainter(NINE_SIXTEEN),
      pages: [page],
      layouts: [layout],
      look,
      rate: { num: 30, den: 1 },
      ...(at.white === true ? { whiteRanges: [{ startMs: 0, endMs: 1000 }] } : {}),
    });
    const stage =
      at.headTopY === undefined
        ? {}
        : {
            stage: {
              view: { x: 0, y: 0, width: 1, height: 1 },
              blur: false,
              backdrop: undefined,
              look: { blurPx: 0, darken: 0 },
              headTopY: at.headTopY,
            },
          };
    const circle = { x: 335, y: at.circleY ?? 0, width: 410, height: 410 };
    const faceCircle = at.circleY === undefined ? {} : { faceCircle: { circle, src: circle } };
    pass.render(dark, { ...ctx(0), ...stage, ...faceCircle });
    return drawn;
  }

  it('puts a page over a wide picture on a solid #1E1D1C pill, in place', () => {
    const [pill, text] = layers({ white: true });
    const mid = Math.floor((pill?.box.height ?? 0) / 2) * (pill?.box.width ?? 0) * 4 + 4 * 20;
    expect([...(pill?.data.subarray(mid, mid + 4) ?? [])]).toEqual([0x1e, 0x1d, 0x1c, 255]);
    expect(text?.box.y).toBe(layers({})[0]?.box.y);
  });

  it('never draws the pill without a white page: bright footage gets the see-through scrim', () => {
    const bright: RgbaFrame = { ...dark, data: new Uint8Array(dark.data.length).fill(240) };
    const surface = createFakeSurface(NINE_SIXTEEN);
    const drawn: RgbaRegion[] = [];
    const spy = { ...surface, drawLayer: (r: RgbaRegion) => drawn.push(r) };
    const pass = new CaptionPass({
      surface: spy,
      painter: createFakePainter(NINE_SIXTEEN),
      pages: [page],
      layouts: [layout],
      look,
      rate: { num: 30, den: 1 },
    });
    pass.render(bright, ctx(0));
    const [scrim] = drawn;
    const mid = Math.floor((scrim?.box.height ?? 0) / 2) * (scrim?.box.width ?? 0) * 4 + 4 * 20;
    const [r, g, b, a] = [...(scrim?.data.subarray(mid, mid + 4) ?? [])];
    expect([r, g, b]).toEqual([0, 0, 0]);
    expect(a).toBeLessThan(255);
  });

  it('lifts the page and its pill above a shrunk speaker’s head', () => {
    const [pill, text] = layers({ headTopY: 900 });
    expect((pill?.box.y ?? 0) + (pill?.box.height ?? 0)).toBeLessThanOrEqual(900);
    expect(text?.box.y ?? 0).toBeLessThan(layers({})[0]?.box.y ?? 0);
  });

  it('lifts to the face-circle, not the stage head, when both are on', () => {
    const both = layers({ headTopY: 600, circleY: 1356 })[1]?.box.y;
    expect(both).toBe(layers({ circleY: 1356 })[1]?.box.y);
    expect(both).not.toBe(layers({ headTopY: 600 })[1]?.box.y);
  });

  it('puts a face-circle page on a pill, lifted clear of the circle', () => {
    const [pill, text] = layers({ circleY: 1356 });
    const [plain] = layers({});
    if (pill === undefined || text === undefined || plain === undefined) throw new Error('none');
    const mid = Math.floor(pill.box.height / 2) * pill.box.width * 4 + 4 * 20;
    expect([...pill.data.subarray(mid, mid + 4)]).toEqual([0x1e, 0x1d, 0x1c, 255]);
    expect(pill.box.y + pill.box.height).toBeLessThanOrEqual(1356);
    expect(text.box.y).toBeLessThan(plain.box.y);
  });
});
