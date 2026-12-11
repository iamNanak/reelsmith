import { describe, expect, it } from 'vitest';
import type { Rect, Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { Surface } from '../ports/surface.port.js';
import { surfaceContract } from '../../test/contract/surface.contract.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { napiCompositing, napiSelfBlendIsExact } from './napi-blend-probe.js';
import { createFullPath, createLayerCache } from './napi-full-path.js';
import { createNapiSurface, type CompositeKind } from './napi-surface.adapter.js';

surfaceContract('fake', createFakeSurface);
// Where the probe finds the self-blend inexact (x64), the identity case does not run and the
// composition root keeps the speaker skip and bands off; the probe test pins which builds.
const exactSelfBlend = napiSelfBlendIsExact();
surfaceContract('@napi-rs/canvas', createNapiSurface, { exactSelfBlend, roundsCorners: true });
surfaceContract('@napi-rs/canvas, bands off', (size) => createNapiSurface(size, { bands: false }), {
  exactSelfBlend,
  roundsCorners: true,
});

/** Big enough that a camera draw shows the canvas's earlier content in a few bytes. */
const SIZE: Size = { width: 108, height: 192 };

/** A seeded random generator (LCG), so every run draws the same bytes. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function noise(seed: number, size: Size = SIZE): RgbaFrame {
  const next = random(seed);
  const data = new Uint8Array(size.width * size.height * 4);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.floor(next() * 256);
  return { ...size, data };
}

const layer = {
  box: { x: 2, y: 3, width: 20, height: 9 },
  data: noise(7).data.subarray(0, 20 * 9 * 4),
};
/** Views where the camera draw of noise(3) differs by a byte or two with the canvas under it. */
const views = [
  { x: 13.36, y: 41.8, width: 82.3, height: 146.31 },
  { x: 4.52, y: 15.3, width: 91.34, height: 162.38 },
  { x: 3.33, y: 21.55, width: 93.5, height: 166.22 },
];

/** Footage drawn without a read, then a camera frame over what it left. */
function draw(target: Pick<Surface, 'drawFrame' | 'drawMasked' | 'drawLayer'>, camera: Rect): void {
  target.drawFrame(noise(1), undefined);
  const footage = noise(3);
  target.drawFrame(footage, camera);
  target.drawMasked(footage, camera);
  target.drawLayer(layer);
}

describe('napi surface: deferred drawing', () => {
  it("gives today's whole-frame bytes when drawing goes on without a read", () => {
    for (const camera of views) {
      const today = createFullPath(SIZE, createLayerCache());
      draw(today, camera);
      const surface = createNapiSurface(SIZE, { bands: false });
      draw(surface, camera);
      expect(Buffer.compare(surface.read(), today.read())).toBe(0);
    }
  });

  it('restores the canvas before a camera frame that follows band frames', () => {
    for (const camera of views) {
      const kinds: CompositeKind[] = [];
      const bands = createNapiSurface(SIZE, { onComposite: (kind) => kinds.push(kind) });
      const whole = createNapiSurface(SIZE, { bands: false });
      for (const surface of [bands, whole]) {
        surface.drawFrame(noise(1));
        surface.drawLayer(layer);
      }
      expect(Buffer.compare(bands.read(), whole.read())).toBe(0);
      const footage = noise(3);
      for (const surface of [bands, whole]) surface.drawFrame(footage, camera);
      expect(Buffer.compare(bands.read(), whole.read())).toBe(0);
      // And straight back to a band frame, which never reads the whole canvas.
      for (const surface of [bands, whole]) {
        surface.drawFrame(noise(4));
        surface.drawLayer(layer);
      }
      expect(Buffer.compare(bands.read(), whole.read())).toBe(0);
      expect(kinds).toEqual(['band', 'restore', 'full', 'band']);
    }
  });

  it('needs no restore for a clipped camera frame: it covers every pixel itself', () => {
    const kinds: CompositeKind[] = [];
    const bands = createNapiSurface(SIZE, { onComposite: (kind) => kinds.push(kind) });
    const whole = createNapiSurface(SIZE, { bands: false });
    for (const surface of [bands, whole]) {
      surface.drawFrame(noise(1));
      surface.drawLayer(layer);
    }
    expect(Buffer.compare(bands.read(), whole.read())).toBe(0);
    const clip = { x: 0, y: 48, width: 108, height: 96 };
    const view = { x: 10, y: 50, width: 72, height: 128, clip };
    for (const surface of [bands, whole]) surface.drawFrame(noise(3), view);
    expect(Buffer.compare(bands.read(), whole.read())).toBe(0);
    expect(kinds).toEqual(['band', 'full']);
  });

  it('reports how each read was composited', () => {
    const kinds: CompositeKind[] = [];
    const surface = createNapiSurface(SIZE, { onComposite: (kind) => kinds.push(kind) });
    surface.drawFrame(noise(1), views[0]);
    surface.read();
    surface.read();
    expect(kinds).toEqual(['full', 'full']);
  });
});

const probed = napiCompositing();

describe('napi surface: images', () => {
  const photo = noise(11, { width: 30, height: 20 });

  it('the same RgbaImage drawn on 3 frames is uploaded once (onUpload counter)', () => {
    let uploads = 0;
    const surface = createNapiSurface(SIZE, { onUpload: () => (uploads += 1) });
    for (let seed = 1; seed <= 3; seed += 1) {
      surface.drawFrame(noise(seed));
      surface.drawImage({
        image: photo,
        dest: { x: 4.5, y: 10.25, width: 60, height: 40 },
        opacity: 0.8,
      });
      surface.read();
    }
    expect(uploads).toBe(1);
    surface.drawImage({ image: noise(12, { width: 30, height: 20 }), dest: layer.box, opacity: 1 });
    surface.read();
    expect(uploads).toBe(2);
  });

  it('bands an image frame with the same bytes as the whole-frame path', () => {
    const draws = [
      { image: photo, dest: { x: 4.5, y: 60.25, width: 60, height: 40.5 }, opacity: 0.8 },
      {
        image: photo,
        src: { x: 3, y: 2, width: 20, height: 15 },
        dest: { x: -10, y: 40, width: 130, height: 50 },
        opacity: 1,
        clip: { x: 5, y: 50, width: 90, height: 30 },
        radiusPx: 6.5,
        border: { color: '#ffffff', widthPx: 2 },
      },
    ];
    for (const draw of draws) {
      const kinds: CompositeKind[] = [];
      // As the composition root configures this build: bands only where the probe allows them.
      const bands = createNapiSurface(SIZE, {
        bands: probed.bands,
        onComposite: (kind) => kinds.push(kind),
      });
      const whole = createNapiSurface(SIZE, { bands: false });
      for (const surface of [bands, whole]) {
        surface.drawFrame(noise(5));
        surface.drawImage(draw);
        surface.drawLayer(layer);
      }
      expect(Buffer.compare(bands.read(), whole.read())).toBe(0);
      expect(kinds).toEqual([probed.bands ? 'band' : 'full']);
    }
  });
});

describe('napi surface: stage backdrop', () => {
  function flat(colour: readonly [number, number, number], alpha: number): RgbaFrame {
    const data = new Uint8Array(SIZE.width * SIZE.height * 4);
    for (let i = 0; i < data.length; i += 4) data.set([...colour, alpha], i);
    return { ...SIZE, data };
  }

  it('covers every pixel with the opaque frame, darkened, whatever the mask', () => {
    const surface = createNapiSurface(SIZE);
    surface.drawFrame(noise(1), undefined);
    surface.drawBlurredFrame?.(flat([200, 100, 40], 0), { blurPx: 16, darken: 0.4 });
    const out = surface.read();
    for (const at of [0, SIZE.width * 4 * 96 + 200, out.length - 4]) {
      expect(out[at]).toBeGreaterThanOrEqual(118);
      expect(out[at]).toBeLessThanOrEqual(122);
      expect(out[at + 3]).toBe(255);
    }
  });

  it('blurs: a hard edge turns into a ramp', () => {
    const half = flat([0, 0, 0], 255);
    for (let y = 0; y < SIZE.height; y++)
      for (let x = SIZE.width / 2; x < SIZE.width; x++)
        half.data.fill(255, (y * SIZE.width + x) * 4, (y * SIZE.width + x) * 4 + 3);
    const surface = createNapiSurface(SIZE);
    surface.drawBlurredFrame?.(half, { blurPx: 24, darken: 0 });
    const out = surface.read();
    const row = SIZE.width * 4 * 96;
    const at = (x: number) => out[row + x * 4] ?? 0;
    expect(at(SIZE.width / 2 - 2)).toBeGreaterThan(40);
    expect(at(SIZE.width / 2 + 1)).toBeLessThan(215);
    expect(at(2)).toBeLessThan(at(SIZE.width - 3));
  });
});
