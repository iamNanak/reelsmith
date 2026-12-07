import { describe, expect, it } from 'vitest';
import { EFFECT_ID, uniformValues, type Effect } from '../../src/effects/effect.js';
import type { RgbaImage } from '../../src/ports/display-list-painter.port.js';
import type { EffectRunner } from '../../src/ports/effect-runner.port.js';

/**
 * The shared effect contract. Every effect under src/effects/ runs it from its own test:
 *   effectContract(myEffect, createCanvasKitEffectRunner);
 */

/** A small gradient with a soft alpha edge, so effects have something to change. */
function gradient(): RgbaImage {
  const width = 16;
  const height = 8;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set([x * 16, y * 32, 128, x < 12 ? 255 : 128], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function shapeCases(effect: Effect) {
  it('has a kebab-case id and a title', () => {
    expect(effect.id).toMatch(EFFECT_ID);
    expect(effect.title.trim()).not.toBe('');
  });

  it('declares each uniform once, with its default inside its range', () => {
    const names = effect.uniforms.map((uniform) => uniform.name);
    expect(new Set(names).size).toBe(names.length);
    for (const uniform of effect.uniforms) {
      expect(uniform.min).toBeLessThanOrEqual(uniform.default);
      expect(uniform.default).toBeLessThanOrEqual(uniform.max);
    }
  });

  it('clamps values to each uniform range', () => {
    const huge = Object.fromEntries(effect.uniforms.map((uniform) => [uniform.name, 1e9]));
    expect(uniformValues(effect, huge)).toEqual(effect.uniforms.map((uniform) => uniform.max));
  });
}

function runCases(effect: Effect, createRunner: () => Promise<EffectRunner>) {
  it('compiles, with the SkSL uniforms exactly as declared', async () => {
    const compiled = (await createRunner()).compile(effect);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(compiled.value.uniformNames).toEqual(effect.uniforms.map((uniform) => uniform.name));
  });

  it('keeps the layer size and gives the same bytes every time (determinism)', async () => {
    const runner = await createRunner();
    const input = { image: gradient() };
    const first = runner.apply(effect, input);
    const second = runner.apply(effect, input);
    if (!first.ok || !second.ok) throw new Error('the effect did not run');
    expect([first.value.width, first.value.height]).toEqual([16, 8]);
    expect(first.value.data.length).toBe(16 * 8 * 4);
    expect(second.value.data).toEqual(first.value.data);
    runner.dispose();
  });
}

export function effectContract(effect: Effect, createRunner: () => Promise<EffectRunner>) {
  describe(`Effect contract: ${effect.id}`, { timeout: 30_000 }, () => {
    shapeCases(effect);
    runCases(effect, createRunner);
  });
}
