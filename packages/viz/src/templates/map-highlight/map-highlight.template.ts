import type { GeoProjection } from 'd3-geo';
import { closestKey } from '@reelsmith/schema';
import type { DisplayItem } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import { staggerOffset } from '../../domain/motion-timing.js';
import { checkOneHighlight, highlightIndex } from '../../domain/slots.js';
import { defineTemplate, type FrameContext, type VizIssue } from '../../domain/template.js';
import { estimateTextWidth } from '../../domain/text-fit.js';
import { bodyFont } from '../../domain/theme.js';
import { fitProjection, geoPathData, placePoint } from '../../layout/geo.js';
import { knownPlaceNames, resolvePlace, type Place } from '../../layout/places.js';
import { dot } from '../../layout/shapes.js';
import { withTitle } from '../../layout/title.js';
import { countries } from '../../layout/world-atlas.js';
import { MapHighlightSlots, type MapHighlightData, type MapPlace } from './slots.schema.js';

function toPlace(place: MapPlace): Place | undefined {
  if (place.lon !== undefined && place.lat !== undefined) {
    return { kind: 'city', name: place.name, coordinates: [place.lon, place.lat] };
  }
  return resolvePlace(place.name);
}

function checkPlaces(data: MapHighlightData): VizIssue[] {
  return data.places.flatMap((place, i): VizIssue[] => {
    if (toPlace(place) !== undefined) return [];
    const guess = closestKey(place.name.toLowerCase(), knownPlaceNames());
    return [
      {
        severity: 'error',
        code: 'UNKNOWN_PLACE',
        path: `data.places[${String(i)}].name`,
        message: `"${place.name}" is not a known country or city`,
        hint:
          guess === undefined
            ? 'Use a country or major city name, or give lon and lat.'
            : `Did you mean "${guess}"? Or give lon and lat.`,
      },
    ];
  });
}

function landItems(
  projection: GeoProjection,
  lit: ReadonlyMap<string, DisplayItem['opacity']>,
): DisplayItem[] {
  return countries().flatMap((country): DisplayItem[] => {
    const d = geoPathData(projection, country);
    if (d === '') return [];
    const base = { kind: 'path', d, stroke: { color: 'background', widthPx: 1.5 } } as const;
    const shown = lit.get(country.properties.name);
    const land: DisplayItem = { ...base, fill: 'neutral', opacity: 0.35 };
    return shown === undefined ? [land] : [land, { ...base, fill: 'accent', opacity: shown }];
  });
}

interface Marker {
  readonly place: Place;
  readonly accent: boolean;
  readonly shown: number;
}

function markerItems(ctx: FrameContext, projection: GeoProjection, marker: Marker): DisplayItem[] {
  const [x = 0, y = 0] = projection(placePoint(marker.place)) ?? [];
  const r = ctx.minTextPx * 0.22;
  const sizePx = ctx.bodyPx;
  const halfWidth = estimateTextWidth(marker.place.name, sizePx) / 2;
  const { box } = ctx;
  const labelX = Math.min(Math.max(x, box.x + halfWidth), box.x + box.width - halfWidth);
  const labelY = Math.max(box.y, y - r - sizePx * 1.3);
  const color = marker.accent ? 'accent' : 'text';
  const pin: DisplayItem[] =
    marker.place.kind === 'city'
      ? [{ ...dot({ cx: x, cy: y, r, fill: color }), opacity: marker.shown }]
      : [];
  const label: DisplayItem = {
    kind: 'text',
    text: marker.place.name,
    ...{ x: labelX, y: labelY, align: 'center', color, opacity: marker.shown },
    font: { ...bodyFont(ctx.theme), sizePx },
  };
  return [...pin, label];
}

function routeItem(
  ctx: FrameContext,
  projection: GeoProjection,
  places: readonly Place[],
): DisplayItem[] {
  if (places.length < 2) return [];
  const d = geoPathData(projection, { type: 'LineString', coordinates: places.map(placePoint) });
  const stroke = {
    color: 'accent',
    widthPx: Math.max(4, ctx.minTextPx * 0.1),
    cap: 'round',
  } as const;
  return [{ kind: 'path', d, stroke, trim: { start: 0, end: ctx.motion.value } }];
}

function frame(data: MapHighlightData, ctx: FrameContext): DisplayItem[] {
  const places = data.places.map(toPlace).filter((p): p is Place => p !== undefined);
  const titled = withTitle(ctx, data.title);
  const mapCtx = { ...ctx, box: titled.body };
  const projection = fitProjection(places, titled.body, ctx.minTextPx * 1.5);
  const accent = highlightIndex(data.places, places.length - 1);
  const shownAt = (i: number): number =>
    easedProgress(
      ctx.motion.localMs,
      staggerOffset(ctx.motion.timing, i, places.length),
      ctx.motion.settleMs,
    );
  const markers = places.map((place, i): Marker => ({
    place,
    accent: i === accent,
    shown: shownAt(i),
  }));
  const lit = new Map(
    markers
      .filter((m) => m.place.kind === 'country')
      .map((m) => [m.place.name, m.accent ? m.shown : m.shown * 0.5]),
  );
  return [
    ...landItems(projection, lit),
    ...(data.route ? routeItem(ctx, projection, places) : []),
    ...markers.flatMap((marker) => markerItems(mapCtx, projection, marker)),
    ...titled.items,
  ];
}

export const mapHighlightTemplate = defineTemplate({
  id: 'map-highlight',
  summary:
    'Countries or cities lit up on a map, optional route line. Data: title?, places[{name, highlight?, lon?, lat?}], route?',
  layouts: ['full-screen', 'behind-speaker', 'split', 'face-circle'],
  slots: MapHighlightSlots,
  example: { places: [{ name: 'Delhi' }, { name: 'Dubai', highlight: true }], route: true },
  check: (data) => [...checkPlaces(data), ...checkOneHighlight(data.places, 'data.places')],
  frame,
});
