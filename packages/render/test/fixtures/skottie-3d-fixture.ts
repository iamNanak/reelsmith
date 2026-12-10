/**
 * A self-made 3D Lottie (1080×1920, 30 fps, 30 frames) for the Skottie 3D spike: a camera
 * layer (`ty` 13, zoom ZOOM) looking at the frame centre, a 3D (`ddd`) white card `card` that
 * swings from facing the camera (frame 0) to 60° about Y (frame 20), and a 3D text layer
 * `slot:title` on the card. With `camera: false` the camera layer is left out (Skottie's
 * default camera). Written for these tests; no third-party content.
 */
type Json = Record<string, unknown>;

export const SKOTTIE_3D = {
  centre: { x: 540, y: 960 },
  cardWidth: 600,
  cardHeight: 360,
  /** The camera's zoom (`pe`), px: a 50 mm-like lens on a 1080-wide comp. */
  zoom: 1500,
  font: 'NotoSans-Bold',
} as const;

const still = (k: unknown) => ({ a: 0, k });

function swing(): Json {
  return {
    a: 1,
    k: [
      { t: 0, s: [0], o: { x: [0.16], y: [1] }, i: { x: [0.3], y: [1] } },
      { t: 20, s: [60] },
    ],
  };
}

function transform3d(z: number): Json {
  const { x, y } = SKOTTIE_3D.centre;
  return {
    a: still([0, 0, 0]),
    p: still([x, y, z]),
    s: still([100, 100, 100]),
    or: still([0, 0, 0]),
    rx: still(0),
    ry: swing(),
    rz: still(0),
    o: still(100),
  };
}

function cameraLayer(): Json {
  const { x, y } = SKOTTIE_3D.centre;
  return {
    ddd: 1,
    ty: 13,
    nm: 'camera',
    ind: 1,
    ip: 0,
    op: 30,
    st: 0,
    pe: still(SKOTTIE_3D.zoom),
    ks: {
      a: still([x, y, 0]),
      p: still([x, y, -SKOTTIE_3D.zoom]),
      or: still([0, 0, 0]),
      rx: still(0),
      ry: still(0),
      rz: still(0),
      o: still(100),
    },
  };
}

function cardLayer(): Json {
  const tr = {
    ty: 'tr',
    p: still([0, 0]),
    a: still([0, 0]),
    s: still([100, 100]),
    r: still(0),
    o: still(100),
  };
  const size = [SKOTTIE_3D.cardWidth, SKOTTIE_3D.cardHeight];
  return {
    ddd: 1,
    ty: 4,
    nm: 'card',
    ind: 2,
    ip: 0,
    op: 30,
    st: 0,
    ks: transform3d(0),
    shapes: [
      {
        ty: 'gr',
        nm: 'plate',
        it: [
          { ty: 'rc', nm: 'rect', d: 1, s: still(size), p: still([0, 0]), r: still(0) },
          { ty: 'fl', nm: 'color:card', c: still([1, 1, 1, 1]), o: still(100), r: 1 },
          tr,
        ],
      },
    ],
  };
}

function titleLayer(): Json {
  const style = {
    t: 'TITLE',
    f: SKOTTIE_3D.font,
    s: 120,
    j: 2,
    fc: [0.9, 0.1, 0.2],
    lh: 140,
    tr: 0,
  };
  return {
    ddd: 1,
    ty: 5,
    nm: 'slot:title',
    ind: 3,
    ip: 0,
    op: 30,
    st: 0,
    // A hair in front of the card so the two never z-fight.
    ks: transform3d(-2),
    t: { d: { k: [{ t: 0, s: style }] }, a: [], m: { a: still([0, 0]), g: 1 }, p: {} },
  };
}

/** The cue-template shape: the camera and 3D layers inside a precomp, like Mural's `featured-group`. */
function precomp(): Json {
  return {
    ty: 0,
    nm: 'hero-group',
    refId: 'hero',
    ind: 1,
    ip: 0,
    op: 30,
    st: 0,
    w: 1080,
    h: 1920,
    ks: {
      a: still([540, 960, 0]),
      p: still([540, 960, 0]),
      s: still([100, 100, 100]),
      r: still(0),
      o: still(100),
    },
  };
}

export function skottie3dFixture(options: { camera: boolean; precomp?: boolean }): Json {
  const own = [titleLayer(), cardLayer()];
  const layers = options.camera ? [cameraLayer(), ...own] : own;
  const base = {
    v: '5.12.0',
    ddd: 1,
    fr: 30,
    ip: 0,
    op: 30,
    w: 1080,
    h: 1920,
    fonts: { list: [{ fName: SKOTTIE_3D.font, fFamily: 'Noto Sans', fStyle: 'Bold' }] },
  };
  if (options.precomp !== true) return { ...base, layers };
  return { ...base, assets: [{ id: 'hero', layers }], layers: [precomp()] };
}
