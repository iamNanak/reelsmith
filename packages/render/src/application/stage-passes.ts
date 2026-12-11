import type { EditPlan } from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type { ImageDecoder } from '../ports/image-decoder.port.js';
import type { PassStages } from './stage-context.js';
import type { PreparedRender } from './prepare-render.js';
import type { RenderScene } from './render-scene.js';
import { createStageBackdrops, stageLook } from './stage-backdrops.js';
import { stagePicturePaths, stagePictures } from './stage-setup.js';

const NO_IMAGES: ImageSource = { image: () => undefined };

/** The stages' pass input: each backdrop the nearest picture, else the speaker's own frame. */
export function stagePasses(
  deps: { readonly imageDecoder?: ImageDecoder; readonly images?: ImageSource },
  req: {
    readonly plan: EditPlan;
    readonly prepared: PreparedRender;
    readonly scene: RenderScene;
    readonly media: BrollMediaMap;
  },
): { stages?: PassStages } {
  const { scene } = req;
  if (scene.stages.length === 0) return {};
  const size = scene.layout.size;
  const pictures = stagePictures(req.plan, req.prepared.timeline, req.media);
  const paths =
    deps.imageDecoder === undefined
      ? new Map<string, string>()
      : stagePicturePaths(scene.stages, pictures);
  const decoder = deps.imageDecoder;
  const backdrops =
    decoder === undefined
      ? { get: () => undefined, prepare: () => Promise.resolve() }
      : createStageBackdrops(
          { decoder, images: deps.images ?? NO_IMAGES, size },
          scene.stages,
          paths,
        );
  return { stages: { scheduled: scene.stages, backdrops, look: stageLook(size) } };
}
