import { fileURLToPath } from 'node:url';
import { engineError, err, type Analysis, type EditPlan } from '@reelsmith/schema';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsFontProvider } from '../src/adapters/fs-font-provider.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createRenderJob, type RenderDeps } from '../src/application/render-job.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';
import { DEFAULT_CAPTION_DESIGN } from '../src/domain/caption-paint.js';
import type { FaceTrackSource } from '../src/ports/face-track-source.port.js';
import { billboardExample } from './fixtures/billboard-example.js';
import { createFakePainter } from './fakes/fake-painter.js';
import { createFakeSurface, type FakeSurface } from './fakes/fake-surface.js';

export const STYLES_DIR = fileURLToPath(new URL('./fixtures/static-style/', import.meta.url));

const example = billboardExample();

/** No face-track files exist in unit tests. */
const NO_FACE_TRACKS: FaceTrackSource = {
  read: () => Promise.resolve(err(engineError('FACE_TRACK_UNREADABLE', 'no file'))),
};

/** docs/examples billboard plan pointed at the fixture style. */
export const fixturePlan: EditPlan = {
  ...example.plan,
  style: { ...example.plan.style, id: 'billboard-fixture' },
};
export const fixtureAnalysis: Analysis = example.analysis;

export interface Harness {
  readonly deps: RenderDeps;
  /** Every surface the job made, in order. */
  readonly surfaces: FakeSurface[];
}

/** A render job on fake pixels (fake painter and surface) with the real fixture style. */
export function fakeHarness(overrides: Partial<RenderDeps> = {}, stylesDir = STYLES_DIR): Harness {
  const styles = createFsStyleSource({ stylesDir });
  const surfaces: FakeSurface[] = [];
  let clock = 0;
  const deps: RenderDeps = {
    styles,
    validateStyleSlots: createValidateStyleSlots({ styles, validator: createAjvSlotValidator() }),
    fonts: createFsFontProvider({ stylesDir }),
    createPainter: ({ size }) => Promise.resolve(createFakePainter(size)),
    createSurface: (size) => {
      const surface = createFakeSurface(size);
      surfaces.push(surface);
      return surface;
    },
    // The fake surface blends exactly, as arm64 Skia does.
    skipSpeakerOverOwnFootage: true,
    captionDesign: DEFAULT_CAPTION_DESIGN,
    faceTracks: NO_FACE_TRACKS,
    now: () => (clock += 300),
    ...overrides,
  };
  return { deps, surfaces };
}

export const job = (harness: Harness) => createRenderJob(harness.deps);
