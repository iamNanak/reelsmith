/**
 * The effect contract. An effect is an SkSL runtime shader that reads one child shader, the
 * layer it is applied to, and writes the new pixel:
 *
 *   uniform shader layer;
 *   uniform float strength;          // one float uniform per entry in `uniforms`, same order
 *   half4 main(float2 xy) { return layer.eval(xy) * strength; }
 *
 * Effects never animate on their own: whoever applies one passes its uniform values per frame.
 */
interface EffectUniform {
  /** The `uniform float <name>` in the SkSL. */
  readonly name: string;
  readonly min: number;
  readonly max: number;
  /** Used when the caller does not set it; also the "no change" value where one exists. */
  readonly default: number;
}

export interface Effect {
  /** Lowercase letters, digits and dashes, unique among registered effects. */
  readonly id: string;
  /** One line for people: what it looks like. */
  readonly title: string;
  readonly sksl: string;
  /** Float uniforms after the child shader, in declaration order. */
  readonly uniforms: readonly EffectUniform[];
}

/** Ids are folder names under src/effects/. */
export const EFFECT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Uniform values in declaration order: the caller's value clamped to range, else the default. */
export function uniformValues(
  effect: Effect,
  values: Readonly<Record<string, number>> = {},
): number[] {
  return effect.uniforms.map((uniform) => {
    const value = values[uniform.name] ?? uniform.default;
    return Math.min(uniform.max, Math.max(uniform.min, value));
  });
}
