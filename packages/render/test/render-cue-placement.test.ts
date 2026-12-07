import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';
import type { Rect } from '../src/domain/geometry.js';
import { isObject } from '../src/domain/lottie-json.js';
import type { FaceTrackSource } from '../src/ports/face-track-source.port.js';
import type { StyleSource } from '../src/ports/style-source.port.js';
import { createFakePainter } from './fakes/fake-painter.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job, STYLES_DIR } from './render-harness.js';

/** The fixture style, with `x-reelsmith.placement` added to its featured slot. */
function placedStyles(): StyleSource {
  const styles = createFsStyleSource({ stylesDir: STYLES_DIR });
  return {
    ...styles,
    readStyle: async (id) => {
      const style = await styles.readStyle(id);
      if (!style.ok || !isObject(style.value.slotSchema)) return style;
      const schema = structuredClone(style.value.slotSchema) as {
        properties: { featured: { 'x-reelsmith': Record<string, unknown> } };
      };
      schema.properties.featured['x-reelsmith'].placement = { to: 'head', overlapPx: 60 };
      return ok({ ...style.value, slotSchema: schema });
    },
  };
}

const track = (y: number): FaceTrackSource => ({
  read: () =>
    Promise.resolve(
      ok({
        version: 1,
        samples: Array.from({ length: 90 }, (_, i) => ({
          atMs: i * 100,
          box: { x: 0.4, y, w: 0.2, h: 0.15 },
        })),
      }),
    ),
});

async function renderCues(options: { placed: boolean; faceY?: number }) {
  const dests: Rect[] = [];
  const styles = options.placed ? placedStyles() : createFsStyleSource({ stylesDir: STYLES_DIR });
  const harness = fakeHarness({
    styles,
    validateStyleSlots: createValidateStyleSlots({ styles, validator: createAjvSlotValidator() }),
    ...(options.faceY === undefined ? {} : { faceTracks: track(options.faceY) }),
    createPainter: ({ size }) => {
      const painter = createFakePainter(size);
      return Promise.resolve({
        ...painter,
        loadCue: (template) => {
          dests.push(template.dest);
          return painter.loadCue(template);
        },
      });
    },
  });
  const sink = recordingSink();
  const result = await job(harness)({
    plan: fixturePlan,
    analysis: fixtureAnalysis,
    faceTrackPath: '/work/a1/face-track.json',
    source: syntheticSource({ frameCount: 30 }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  return { dests, hashes: sink.hashes, issues: result.value.issues };
}

describe('cues placed from the head', { timeout: 60_000 }, () => {
  it('moves every cue box by the face track, and only vertically', async () => {
    const still = await renderCues({ placed: false, faceY: 0.4 });
    const high = await renderCues({ placed: true, faceY: 0.2 });
    const low = await renderCues({ placed: true, faceY: 0.4 });
    expect(high.dests).toHaveLength(3);
    for (const [index, dest] of still.dests.entries()) {
      expect(high.dests[index]).toMatchObject({
        x: dest.x,
        width: dest.width,
        height: dest.height,
      });
      expect(low.dests[index]?.y).toBeGreaterThan(high.dests[index]?.y ?? Infinity);
    }
    // The fixture's baseline is y 800; a face at 0.4 puts the head top near 0.337 × 1920.
    expect(low.dests[0]?.y).not.toBe(still.dests[0]?.y);
    expect(low.hashes).not.toEqual(still.hashes);
    expect(low.issues.map((issue) => issue.code)).not.toContain('CUE_PLACEMENT_NO_FACE');
  });

  it('leaves frames identical without the placement field, face track or not', async () => {
    const without = await renderCues({ placed: false });
    const withTrack = await renderCues({ placed: false, faceY: 0.2 });
    expect(withTrack.hashes).toEqual(without.hashes);
    expect(withTrack.dests).toEqual(without.dests);
  });

  it('keeps the template place and warns when a placed style has no face track', async () => {
    const without = await renderCues({ placed: false });
    const placed = await renderCues({ placed: true });
    expect(placed.hashes).toEqual(without.hashes);
    expect(placed.issues.map((issue) => issue.code)).toContain('CUE_PLACEMENT_NO_FACE');
  });
});
