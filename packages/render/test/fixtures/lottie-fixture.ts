/**
 * A small hand-written Lottie (bodymovin) document for domain tests: a `slot:hero` text layer
 * inside a precomp, a `color:accent` fill on a shape layer, a `color:accent` Fill effect, and
 * in/hold/out markers at 30 fps. Returns a fresh copy each call.
 */
type Json = Record<string, unknown>;

function heroPrecomp(): Json {
  const style = (size: number) => ({ t: 'WORD', f: 'Anton-Regular', s: size, fc: [1, 1, 1] });
  const textLayer = {
    ty: 5,
    nm: 'slot:hero',
    t: {
      d: {
        k: [
          { t: 0, s: style(300) },
          { t: 30, s: style(320) },
        ],
      },
    },
  };
  return { id: 'comp-hero', layers: [textLayer] };
}

function accentEffect(): Json {
  const keyframes = [
    { t: 0, s: [1, 0, 0, 1] },
    { t: 10, s: [0.5, 0, 0, 1] },
  ];
  return {
    ty: 21,
    nm: 'color:accent',
    ef: [
      { ty: 10, nm: 'Layer', v: { a: 0, k: 0 } },
      { ty: 2, nm: 'Color', v: { a: 1, k: keyframes } },
    ],
  };
}

function glowLayer(): Json {
  const items = [
    { ty: 'rc', nm: 'box' },
    { ty: 'fl', nm: 'color:accent', c: { a: 0, k: [1, 0, 0, 1] } },
    { ty: 'fl', nm: 'plain', c: { a: 0, k: [0, 0, 1, 1] } },
  ];
  return {
    ty: 4,
    nm: 'glow',
    shapes: [{ ty: 'gr', nm: 'group', it: items }],
    ef: [accentEffect()],
  };
}

export function lottieFixture(): Json {
  return {
    v: '5.12.0',
    fr: 30,
    ip: 0,
    op: 90,
    w: 1080,
    h: 1920,
    fonts: { list: [{ fName: 'Anton-Regular', fFamily: 'Anton', fStyle: 'Regular' }] },
    markers: [
      { tm: 0, cm: 'in', dr: 12 },
      { tm: 12, cm: 'hold', dr: 0 },
      { tm: 60, cm: 'out', dr: 15 },
    ],
    assets: [heroPrecomp(), { id: 'image-0', p: 'img.png', w: 10, h: 10 }],
    layers: [{ ty: 0, nm: 'hero-group', refId: 'comp-hero' }, glowLayer()],
  };
}
