import { fileURLToPath } from 'node:url';
import type { Analysis, EditPlan } from '@reelsmith/schema';
import { createAjvSlotValidator } from '../src/adapters/ajv-slot-validator.adapter.js';
import { createFsFontProvider } from '../src/adapters/fs-font-provider.adapter.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createRenderJob, type RenderDeps } from '../src/application/render-job.js';
import { createValidateStyleSlots } from '../src/application/validate-style-slots.js';
import { DEFAULT_CAPTION_LOOK } from '../src/domain/caption-paint.js';
import { billboardExample } from './fixtures/billboard-example.js';
import { createFakePainter } from './fakes/fake-painter.js';
import { createFakeSurface, type FakeSurface } from './fakes/fake-surface.js';

export const STYLES_DIR = fileURLToPath(new URL('./fixtures/static-style/', import.meta.url));

const example = billboardExample();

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
    createPainter: () => Promise.resolve(createFakePainter()),
    createSurface: (size) => {
      const surface = createFakeSurface(size);
      surfaces.push(surface);
      return surface;
    },
    look: DEFAULT_CAPTION_LOOK,
    now: () => (clock += 300),
    ...overrides,
  };
  return { deps, surfaces };
}

export const job = (harness: Harness) => createRenderJob(harness.deps);
