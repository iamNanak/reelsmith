import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { geoCentroid, geoMercator, geoPath, type GeoProjection } from 'd3-geo';
import type { Box } from '../domain/safe-area.js';
import type { Place } from './places.js';

/** Degrees of context kept around each place, so a single city is not zoomed in to a dot. */
const CONTEXT_LON = 9;
const CONTEXT_LAT = 6;

/** Where a place sits, as [longitude, latitude]. */
export function placePoint(place: Place): [number, number] {
  return place.kind === 'city' ? [...place.coordinates] : geoCentroid(place.feature);
}

function contextFeature(points: readonly [number, number][]): Feature {
  const corners = points.flatMap(([lon, lat]) => [
    [lon - CONTEXT_LON, lat - CONTEXT_LAT],
    [lon + CONTEXT_LON, lat + CONTEXT_LAT],
  ]);
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiPoint', coordinates: corners },
  };
}

/**
 * A Mercator projection framing the places inside `box` with a margin, clipped to the box so
 * nothing is drawn outside it.
 */
export function fitProjection(places: readonly Place[], box: Box, margin: number): GeoProjection {
  const features: Feature[] = places.flatMap((place) =>
    place.kind === 'country' ? [place.feature] : [],
  );
  const target: FeatureCollection = {
    type: 'FeatureCollection',
    features: [...features, contextFeature(places.map(placePoint))],
  };
  return geoMercator()
    .fitExtent(
      [
        [box.x + margin, box.y + margin],
        [box.x + box.width - margin, box.y + box.height - margin],
      ],
      target,
    )
    .clipExtent([
      [box.x, box.y],
      [box.x + box.width, box.y + box.height],
    ]);
}

/** SVG path data for a geometry under a projection; "" when it is off screen. */
export function geoPathData(projection: GeoProjection, geometry: Feature | Geometry): string {
  return geoPath(projection).digits(1)(geometry) ?? '';
}
