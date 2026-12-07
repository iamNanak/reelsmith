import { describe, expect, it } from 'vitest';
import { effectContract } from '../../test/contract/effect.contract.js';
import { tintEffect } from '../../test/fixtures/effects/tint.effect.js';
import { createCanvasKitEffectRunner } from '../adapters/canvaskit-effect-runner.adapter.js';
import { BUILTIN_EFFECTS } from './builtin-effects.js';
import { createEffectRegistry } from './effect-registry.js';

// Every shipped effect, and the test-only tint, pass the shared contract.
for (const effect of [...BUILTIN_EFFECTS, tintEffect]) {
  effectContract(effect, createCanvasKitEffectRunner);
}

describe('effect registry', () => {
  it('finds a registered effect by id', () => {
    const registry = createEffectRegistry([tintEffect]);
    expect(registry.ids()).toEqual(['test-tint']);
    const found = registry.get('test-tint');
    expect(found.ok && found.value).toBe(tintEffect);
  });

  it('answers EFFECT_UNKNOWN with a did-you-mean', () => {
    const missing = createEffectRegistry([tintEffect]).get('test-tnt');
    expect(missing.ok ? undefined : missing.error).toMatchObject({
      code: 'EFFECT_UNKNOWN',
      hint: 'Did you mean `test-tint`?',
    });
  });

  it('refuses a duplicate or badly named effect (a bug in that effect)', () => {
    expect(() => createEffectRegistry([tintEffect, tintEffect])).toThrow(/twice/);
    expect(() => createEffectRegistry([{ ...tintEffect, id: 'Bad_Id' }])).toThrow(/kebab/);
  });
});

describe('canvaskit effect runner', { timeout: 30_000 }, () => {
  it('applies uniforms: strength 0 changes nothing, 1 tints red', async () => {
    const runner = await createCanvasKitEffectRunner();
    const image = { width: 1, height: 1, data: new Uint8Array([0, 200, 0, 255]) };
    const none = runner.apply(tintEffect, { image });
    const full = runner.apply(tintEffect, { image, values: { strength: 1 } });
    expect(none.ok && Array.from(none.value.data)).toEqual([0, 200, 0, 255]);
    expect(full.ok && Array.from(full.value.data)).toEqual([255, 0, 0, 255]);
  });

  it('fails EFFECT_INVALID for SkSL that does not compile or does not match its uniforms', async () => {
    const runner = await createCanvasKitEffectRunner();
    const broken = runner.compile({ ...tintEffect, id: 'broken', sksl: 'half4 main(' });
    expect(broken.ok ? undefined : broken.error.code).toBe('EFFECT_INVALID');
    const mismatch = runner.compile({ ...tintEffect, id: 'mismatch', uniforms: [] });
    expect(mismatch.ok ? undefined : mismatch.error.code).toBe('EFFECT_INVALID');
  });
});
