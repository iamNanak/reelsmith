// Spike D3 (throwaway). A hand-written Lottie fixture and the JSON-edit injection we own.
// 1080x1920, 30 fps, 30 frames. Markers: in 0-10, hold 10-20, out 20-30.
// Layers: "slot:hero" text (no embedded glyphs), "card" shape whose fill is "color:accent".

const W = 1080;
const H = 1920;

const still = (k) => ({ a: 0, k });

const EASE = { o: { x: [0.3], y: [0] }, i: { x: [0.7], y: [1] } };

/** Fades in over `in`, holds, fades out over `out`; scales up during `in`. */
function heroTransform() {
  return {
    o: {
      a: 1,
      k: [
        { t: 0, s: [0], ...EASE },
        { t: 10, s: [100], h: 1 },
        { t: 20, s: [100], ...EASE },
        { t: 30, s: [0] },
      ],
    },
    p: still([W / 2, 760, 0]),
    a: still([0, 0, 0]),
    s: {
      a: 1,
      k: [
        { t: 0, s: [60, 60, 100], ...EASE },
        { t: 10, s: [100, 100, 100] },
      ],
    },
    r: still(0),
  };
}

function heroTextLayer() {
  const text = { s: 220, f: 'NotoSans-Bold', t: 'HERO', j: 2, tr: 0, lh: 240, ls: 0 };
  return {
    ty: 5,
    nm: 'slot:hero',
    ind: 1,
    ip: 0,
    op: 30,
    st: 0,
    ks: heroTransform(),
    t: {
      d: { k: [{ t: 0, s: { ...text, fc: [1, 1, 1] } }] },
      p: {},
      m: { g: 1, a: still([0, 0]) },
      a: [],
    },
  };
}

function cardLayer() {
  return {
    ty: 4,
    nm: 'card',
    ind: 2,
    ip: 0,
    op: 30,
    st: 0,
    ks: {
      o: still(100),
      p: still([W / 2, 760, 0]),
      a: still([0, 0, 0]),
      s: still([100, 100, 100]),
      r: still(0),
    },
    shapes: [
      {
        ty: 'gr',
        nm: 'card-group',
        it: [
          { ty: 'rc', nm: 'rect', p: still([0, -70]), s: still([900, 320]), r: still(40) },
          { ty: 'fl', nm: 'color:accent', c: still([1, 0, 0, 1]), o: still(100), r: 1 },
          {
            ty: 'tr',
            p: still([0, 0]),
            a: still([0, 0]),
            s: still([100, 100]),
            r: still(0),
            o: still(100),
          },
        ],
      },
    ],
  };
}

export function makeFixture() {
  return {
    v: '5.7.4',
    fr: 30,
    ip: 0,
    op: 30,
    w: W,
    h: H,
    nm: 'd3-fixture',
    ddd: 0,
    assets: [],
    fonts: {
      list: [
        { fName: 'NotoSans-Bold', fFamily: 'Noto Sans', fStyle: 'Bold', ascent: 75 },
        {
          fName: 'NotoSansDevanagari-Bold',
          fFamily: 'Noto Sans Devanagari',
          fStyle: 'Bold',
          ascent: 75,
        },
      ],
    },
    markers: [
      { tm: 0, cm: 'in', dr: 10 },
      { tm: 10, cm: 'hold', dr: 10 },
      { tm: 20, cm: 'out', dr: 10 },
    ],
    layers: [heroTextLayer(), cardLayer()],
  };
}

function walkLayers(layers, visit) {
  for (const layer of layers) {
    visit(layer);
  }
}

function walkShapes(shapes, visit) {
  for (const shape of shapes ?? []) {
    visit(shape);
    if (shape.ty === 'gr') walkShapes(shape.it, visit);
  }
}

/** Our own injection: edit text and fill colour by layer/shape name. Works with any renderer. */
export function inject(lottie, { text = {}, color = {}, fontName } = {}) {
  const copy = JSON.parse(JSON.stringify(lottie));
  walkLayers(copy.layers, (layer) => {
    const slot = layer.nm?.startsWith('slot:') ? layer.nm.slice(5) : undefined;
    if (layer.ty === 5 && slot !== undefined && text[slot] !== undefined) {
      for (const key of layer.t.d.k) {
        key.s.t = text[slot];
        if (fontName) key.s.f = fontName;
      }
    }
    walkShapes(layer.shapes, (shape) => {
      const name = shape.nm?.startsWith('color:') ? shape.nm.slice(6) : undefined;
      if (shape.ty === 'fl' && name !== undefined && color[name] !== undefined) {
        shape.c = still([...color[name], 1]);
      }
    });
  });
  return copy;
}

export const SIZE = { W, H };
