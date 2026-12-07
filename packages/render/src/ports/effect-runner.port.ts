import type { EngineError, Result } from '@reelsmith/schema';
import type { Effect } from '../effects/effect.js';
import type { RgbaImage } from './display-list-painter.port.js';

/** What a runner learns when it compiles an effect. */
export interface CompiledEffect {
  /** The SkSL's float uniforms, in declaration order (children excluded). */
  readonly uniformNames: readonly string[];
}

/**
 * Runs SkSL effects on pixels. EFFECT_INVALID when the SkSL does not compile or does not
 * match its declared uniforms.
 */
export interface EffectRunner {
  compile(effect: Effect): Result<CompiledEffect, EngineError>;
  /** The effect over `image`, same size, unpremultiplied RGBA. */
  apply(
    effect: Effect,
    input: { readonly image: RgbaImage; readonly values?: Readonly<Record<string, number>> },
  ): Result<RgbaImage, EngineError>;
  dispose(): void;
}
