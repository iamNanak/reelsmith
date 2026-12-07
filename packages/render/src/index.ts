// Public API of @reelsmith/render. Export only what other packages need.
export {
  createValidateStyleSlots,
  type ValidateStyleSlots,
  type ValidateStyleSlotsDeps,
} from './application/validate-style-slots.js';
export { createAjvSlotValidator } from './adapters/ajv-slot-validator.adapter.js';
export { createFsStyleSource } from './adapters/fs-style-source.adapter.js';
export type { SlotSchemaValidator } from './ports/slot-schema-validator.port.js';
export type { StyleFiles, StyleSource } from './ports/style-source.port.js';
export {
  createRenderer,
  type Renderer,
  type RendererDeps,
  type StyleSummary,
} from './create-renderer.js';
export type { RenderFn, RenderRequest } from './application/render-job.js';
export type { ProgressFn } from './application/render-timeline.js';
export type { FrameSink, FrameSource, RgbaFrame } from './ports/frame.port.js';
