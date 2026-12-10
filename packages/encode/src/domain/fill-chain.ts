import { coverFit, coverFitFilters, type Size } from './cover-fit.js';
import { filter, type Filter, type FilterGraphBuilder } from './filter-graph.js';
import { bandSize, type Fill } from './fill-frame.js';

/** The blurred backdrop is drawn at 1/BACKDROP_DIVISOR of the canvas, then scaled up. */
const BACKDROP_DIVISOR = 8;
/** gblur sigma at backdrop size (about 32 px at full size). */
const BACKDROP_SIGMA = 4;
/** Backdrop luma gain: dark enough that the sharp picture and the captions stand out. */
const BACKDROP_GAIN = 0.7;

/** The backdrop's look, for previews that draw the same fill (Studio). */
export const FILL_BACKDROP = {
  divisor: BACKDROP_DIVISOR,
  sigma: BACKDROP_SIGMA,
  gain: BACKDROP_GAIN,
} as const;

/** Display size, then the band cut out (the band is in display pixels). */
function bandCutFilters(fill: Fill): Filter[] {
  const { display, band } = fill.layout;
  return [
    filter('scale', { w: display.width, h: display.height }),
    filter('crop', { w: band.width, h: band.height, x: band.x, y: band.y }),
  ];
}

function backdropFilters(fill: Fill, canvas: Size): Filter[] {
  const small = {
    width: Math.max(2, 2 * Math.round(canvas.width / BACKDROP_DIVISOR / 2)),
    height: Math.max(2, 2 * Math.round(canvas.height / BACKDROP_DIVISOR / 2)),
  };
  const fit = coverFit(bandSize(fill.layout), small);
  return [
    filter('scale', { w: fit.scaleWidth, h: fit.scaleHeight }),
    filter('crop', { w: small.width, h: small.height, x: fit.cropX, y: fit.cropY }),
    filter('gblur', { sigma: BACKDROP_SIGMA }),
    filter('lutyuv', { y: `val*${String(BACKDROP_GAIN)}` }),
    filter('scale', { w: canvas.width, h: canvas.height, flags: 'bicubic' }),
    filter('setsar', ['1']),
  ];
}

export interface FillChainSpec {
  readonly input: string;
  /** Grid and colour filters, applied once before the picture and the backdrop split. */
  readonly head: readonly Filter[];
  readonly fill: Fill;
  readonly canvas: Size;
}

/**
 * Barred source → canvas-size blur-fill: the band, cover-fitted to the picture size along the
 * fill path, overlaid on the blurred band covering the canvas. Returns the output pad label.
 */
export function buildFillChain(graph: FilterGraphBuilder, spec: FillChainSpec): string {
  const { fill, canvas } = spec;
  if (fill.backdrop === 'white') return buildWhiteChain(graph, spec);
  const front = graph.label('fill_front');
  const back = graph.label('fill_back');
  graph.chain({
    inputs: [spec.input],
    filters: [...spec.head, ...bandCutFilters(fill), filter('split', [2])],
    outputs: [front, back],
  });
  const picture = graph.label('fill_picture');
  const path = fill.path;
  graph.chain({
    inputs: [front],
    filters: coverFitFilters(bandSize(fill.layout), fill.layout.picture, path),
    outputs: [picture],
  });
  const backdrop = graph.label('fill_backdrop');
  graph.chain({ inputs: [back], filters: backdropFilters(fill, canvas), outputs: [backdrop] });
  const out = graph.label('fill');
  const { at } = fill.layout;
  graph.chain({
    inputs: [backdrop, picture],
    filters: [filter('overlay', { x: at.x, y: at.y })],
    outputs: [out],
  });
  return out;
}

/** The picture on plain white: the band cut, fitted along the path, then padded to the canvas. */
function buildWhiteChain(graph: FilterGraphBuilder, spec: FillChainSpec): string {
  const { fill, canvas } = spec;
  const { at } = fill.layout;
  const out = graph.label('fill');
  graph.chain({
    inputs: [spec.input],
    filters: [
      ...spec.head,
      ...bandCutFilters(fill),
      ...coverFitFilters(bandSize(fill.layout), fill.layout.picture, fill.path),
      filter('pad', { w: canvas.width, h: canvas.height, x: at.x, y: at.y, color: 'white' }),
    ],
    outputs: [out],
  });
  return out;
}

/**
 * The person mask through the same cut and fit as the picture, padded to the canvas with 0:
 * the backdrop is never the speaker. Expects gray input at the display size.
 */
export function fillMaskFilters(fill: Fill, canvas: Size): Filter[] {
  const { band, at, picture } = fill.layout;
  return [
    filter('crop', { w: band.width, h: band.height, x: band.x, y: band.y }),
    ...coverFitFilters(bandSize(fill.layout), picture, fill.path),
    filter('pad', { w: canvas.width, h: canvas.height, x: at.x, y: at.y, color: 'black' }),
  ];
}
