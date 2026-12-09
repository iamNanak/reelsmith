/**
 * A tiny hook-card Lottie (1080×1920, 30 fps, 30 frames) for the `box:` spike and inject tests:
 * two lines, each a centred point-text layer `slot:line-N` over a plate layer `box:line-N`.
 * Each plate is one rounded `rc` rectangle (centred on its own `p`) with a `color:plate` fill,
 * inside a group, under a shape layer whose transform puts the rectangle's centre at the line's
 * centre. `box:line-1` has a static size; `box:line-2` grows 0 → 400 px wide over frames 0–10
 * (keyframed size). Text uses the bundled Noto Sans Bold. Returns a fresh copy each call.
 */
type Json = Record<string, unknown>;

export const BOX_FIXTURE = {
  /** Plate centres (design px). */
  line1: { x: 540, y: 800 },
  line2: { x: 540, y: 1200 },
  /** Designed plate size, and the designed placeholder text width it hugs. */
  plateWidth: 400,
  plateHeight: 120,
  /** Font name used by the text layers. */
  font: 'NotoSans-Bold',
} as const;

const still = (k: unknown) => ({ a: 0, k });

function transform(x: number, y: number): Json {
  return {
    a: still([0, 0, 0]),
    p: still([x, y, 0]),
    s: still([100, 100, 100]),
    r: still(0),
    o: still(100),
  };
}

function textLayer(line: number, y: number): Json {
  const style = { t: 'WORD', f: BOX_FIXTURE.font, s: 80, j: 2, fc: [1, 1, 1], lh: 96, tr: 0 };
  return {
    ty: 5,
    nm: `slot:line-${String(line)}`,
    ind: line * 10,
    ip: 0,
    op: 30,
    st: 0,
    ks: transform(BOX_FIXTURE.line1.x, y + 28),
    t: { d: { k: [{ t: 0, s: style }] }, a: [], m: { a: still([0, 0]), g: 1 }, p: {} },
  };
}

function plateGroup(size: unknown): Json {
  const tr = {
    ty: 'tr',
    p: still([0, 0]),
    a: still([0, 0]),
    s: still([100, 100]),
    r: still(0),
    o: still(100),
  };
  return {
    ty: 'gr',
    nm: 'plate',
    it: [
      { ty: 'rc', nm: 'rect', d: 1, s: size, p: still([0, 0]), r: still(24) },
      { ty: 'fl', nm: 'color:plate', c: still([1, 0, 0, 1]), o: still(100), r: 1 },
      tr,
    ],
  };
}

function plateLayer(line: number, y: number, size: unknown): Json {
  return {
    ty: 4,
    nm: `box:line-${String(line)}`,
    ind: line * 10 + 1,
    ip: 0,
    op: 30,
    st: 0,
    ks: transform(BOX_FIXTURE.line1.x, y),
    shapes: [plateGroup(size)],
  };
}

const GROW = {
  a: 1,
  k: [
    { t: 0, s: [0, 120], o: { x: [0.3], y: [0] }, i: { x: [0.7], y: [1] } },
    { t: 10, s: [400, 120] },
  ],
};

export function hookBoxFixture(): Json {
  const { line1, line2, plateWidth, plateHeight } = BOX_FIXTURE;
  return {
    v: '5.12.0',
    fr: 30,
    ip: 0,
    op: 30,
    w: 1080,
    h: 1920,
    fonts: { list: [{ fName: BOX_FIXTURE.font, fFamily: 'Noto Sans', fStyle: 'Bold' }] },
    markers: [
      { tm: 0, cm: 'hook.in', dr: 10 },
      { tm: 10, cm: 'hook.hold', dr: 0 },
      { tm: 20, cm: 'hook.out', dr: 10 },
    ],
    layers: [
      textLayer(1, line1.y),
      plateLayer(1, line1.y, still([plateWidth, plateHeight])),
      textLayer(2, line2.y),
      plateLayer(2, line2.y, structuredClone(GROW)),
    ],
  };
}
