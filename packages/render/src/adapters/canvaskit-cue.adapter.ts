import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { ManagedSkottieAnimation } from 'canvaskit-wasm';
import { alphaBounds, padAndClip, unionRect } from '../domain/alpha-bounds.js';
import type { Rect } from '../domain/geometry.js';
import type { CueAnimation, CueTemplate } from '../ports/layer-painter.port.js';
import {
  beginLayer,
  readRegion,
  toArrayBuffer,
  type CkStage,
} from './canvaskit-runtime.adapter.js';

/**
 * A Lottie cue played with Skottie. Its bounding box is found once at load, on a quarter-size
 * probe render of every whole frame, so each output frame moves only that box (the tuned
 * hybrid in 0006) instead of a full-frame layer. The cue is drawn into `template.dest`, where
 * the design frame lands on this canvas.
 */
const PROBE_SCALE = 4;
/** Covers anti-aliasing and the detail lost at quarter size. */
const BOUNDS_PAD = 2 * PROBE_SCALE;

function render(anim: ManagedSkottieAnimation, stage: CkStage, dest: Rect): void {
  const canvas = stage.surface.getCanvas();
  // Without an explicit destination rect Skottie draws into the wrong place (0006 point 5).
  anim.render(canvas, stage.ck.XYWHRect(dest.x, dest.y, dest.width, dest.height));
}

function probeBounds(anim: ManagedSkottieAnimation, stage: CkStage, dest: Rect): Rect | undefined {
  const probe = {
    x: 0,
    y: 0,
    width: Math.ceil(stage.size.width / PROBE_SCALE),
    height: Math.ceil(stage.size.height / PROBE_SCALE),
  };
  const probeDest = {
    x: dest.x / PROBE_SCALE,
    y: dest.y / PROBE_SCALE,
    width: dest.width / PROBE_SCALE,
    height: dest.height / PROBE_SCALE,
  };
  const frames = Math.ceil(anim.duration() * anim.fps());
  let bounds: Rect | undefined;
  for (let frame = 0; frame <= frames; frame += 1) {
    const canvas = beginLayer(stage, probe);
    anim.seekFrame(frame);
    render(anim, stage, probeDest);
    canvas.restore();
    bounds = unionRect(bounds, alphaBounds(readRegion(stage, canvas, probe), probe));
  }
  if (bounds === undefined) return undefined;
  const scaled = {
    x: bounds.x * PROBE_SCALE,
    y: bounds.y * PROBE_SCALE,
    width: bounds.width * PROBE_SCALE,
    height: bounds.height * PROBE_SCALE,
  };
  return padAndClip(scaled, BOUNDS_PAD, stage.size);
}

function invalid(): EngineError {
  return engineError(
    'TEMPLATE_INVALID',
    'The Lottie player could not read template.json.',
    'Export the template again with Bodymovin and check it plays in a Lottie viewer.',
  );
}

function cueFrom(anim: ManagedSkottieAnimation, stage: CkStage, place: { box?: Rect; dest: Rect }) {
  const { box, dest } = place;
  let last: { frame: number; region: { box: Rect; data: Uint8Array } } | undefined;
  return {
    paint(frame: number) {
      if (box === undefined) return undefined;
      if (last?.frame === frame) return last.region;
      const canvas = beginLayer(stage, box);
      anim.seekFrame(frame);
      render(anim, stage, dest);
      canvas.restore();
      last = { frame, region: { box, data: readRegion(stage, canvas, box) } };
      return last.region;
    },
    dispose() {
      anim.delete();
    },
  };
}

export function loadCkCue(
  stage: CkStage,
  template: CueTemplate,
): Result<CueAnimation, EngineError> {
  const assets: Record<string, ArrayBuffer> = {};
  for (const [name, bytes] of Object.entries(template.fonts)) assets[name] = toArrayBuffer(bytes);
  const anim = stage.ck.MakeManagedAnimation(JSON.stringify(template.lottie), assets);
  // The typings say non-null, but CanvasKit returns null for JSON Skottie cannot parse.
  if ((anim as ManagedSkottieAnimation | null) === null) return err(invalid());
  let box: ReturnType<typeof probeBounds>;
  try {
    box = probeBounds(anim, stage, template.dest);
  } catch (error) {
    anim.delete();
    throw error;
  }
  return ok(
    cueFrom(
      anim,
      stage,
      box === undefined ? { dest: template.dest } : { box, dest: template.dest },
    ),
  );
}
