import type { Effect } from '../../../src/effects/effect.js';

/** A test-only effect: pulls the layer towards red by `strength` (0 changes nothing). */
export const tintEffect: Effect = {
  id: 'test-tint',
  title: 'Red tint (test only)',
  uniforms: [{ name: 'strength', min: 0, max: 1, default: 0 }],
  sksl: `
uniform shader layer;
uniform float strength;

half4 main(float2 xy) {
  half4 c = layer.eval(xy);
  return half4(mix(c.rgb, half3(c.a, 0, 0), half(strength)), c.a);
}
`,
};
