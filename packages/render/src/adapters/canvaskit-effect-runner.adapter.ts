import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { CanvasKit, RuntimeEffect } from 'canvaskit-wasm';
import { uniformValues, type Effect } from '../effects/effect.js';
import type { RgbaImage } from '../ports/display-list-painter.port.js';
import type { CompiledEffect, EffectRunner } from '../ports/effect-runner.port.js';
import { freeSurface, loadCanvasKit, makeRasterSurface } from './canvaskit-runtime.adapter.js';

/** SkSL effects on CanvasKit's RuntimeEffect (in the `bin/full` build, like Skottie). */

function invalid(effect: Effect, detail: string): EngineError {
  return engineError('EFFECT_INVALID', `Effect "${effect.id}": ${detail}`);
}

function uniformNames(runtime: RuntimeEffect): string[] {
  const names: string[] = [];
  for (let i = 0; i < runtime.getUniformCount(); i += 1) names.push(runtime.getUniformName(i));
  return names;
}

function compileWith(ck: CanvasKit, effect: Effect): Result<RuntimeEffect, EngineError> {
  let message = 'SkSL did not compile';
  const runtime = ck.RuntimeEffect.Make(effect.sksl, (error) => {
    message = error;
  });
  if (runtime === null) return err(invalid(effect, message));
  const names = uniformNames(runtime);
  const declared = effect.uniforms.map((uniform) => uniform.name);
  if (names.join(',') !== declared.join(',')) {
    runtime.delete();
    return err(
      invalid(effect, `SkSL uniforms [${names.join(', ')}] ≠ declared [${declared.join(', ')}]`),
    );
  }
  return ok(runtime);
}

function imageInfo(ck: CanvasKit, image: RgbaImage) {
  return {
    width: image.width,
    height: image.height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  };
}

function run(ck: CanvasKit, runtime: RuntimeEffect, input: { image: RgbaImage; values: number[] }) {
  const { image } = input;
  const surface = makeRasterSurface(ck, image.width, image.height);
  const source = ck.MakeImage(imageInfo(ck, image), image.data, image.width * 4);
  if (surface === null || source === null) {
    if (surface !== null) freeSurface(surface);
    source?.delete();
    throw new Error('CanvasKit could not make the effect surface');
  }
  const child = source.makeShaderOptions(
    ck.TileMode.Clamp,
    ck.TileMode.Clamp,
    ck.FilterMode.Nearest,
    ck.MipmapMode.None,
  );
  const shader = runtime.makeShaderWithChildren(input.values, [child]);
  const paint = new ck.Paint();
  paint.setShader(shader);
  const canvas = surface.getCanvas();
  canvas.clear(ck.TRANSPARENT);
  canvas.drawRect(ck.XYWHRect(0, 0, image.width, image.height), paint);
  const pixels = canvas.readPixels(0, 0, imageInfo(ck, image));
  [paint, shader, child, source].forEach((item) => {
    item.delete();
  });
  freeSurface(surface);
  if (!(pixels instanceof Uint8Array)) throw new Error('CanvasKit could not read the effect back');
  return { width: image.width, height: image.height, data: new Uint8Array(pixels) };
}

export async function createCanvasKitEffectRunner(): Promise<EffectRunner> {
  const ck = await loadCanvasKit();
  const compiled = new Map<string, RuntimeEffect>();
  const runtimeFor = (effect: Effect): Result<RuntimeEffect, EngineError> => {
    const known = compiled.get(effect.id);
    if (known !== undefined) return ok(known);
    const made = compileWith(ck, effect);
    if (made.ok) compiled.set(effect.id, made.value);
    return made;
  };
  return {
    compile(effect): Result<CompiledEffect, EngineError> {
      const runtime = runtimeFor(effect);
      return runtime.ok ? ok({ uniformNames: uniformNames(runtime.value) }) : runtime;
    },
    apply(effect, input) {
      const runtime = runtimeFor(effect);
      if (!runtime.ok) return runtime;
      const values = uniformValues(effect, input.values);
      return ok(run(ck, runtime.value, { image: input.image, values }));
    },
    dispose() {
      compiled.forEach((runtime) => {
        runtime.delete();
      });
      compiled.clear();
    },
  };
}
