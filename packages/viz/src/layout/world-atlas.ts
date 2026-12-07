import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import atlas from 'world-atlas/countries-110m.json' with { type: 'json' };

/**
 * Country outlines from world-atlas (Natural Earth, public domain; package ISC) at 1:110m,
 * about 108 KB: enough for highlights and zoom-ins on a phone screen.
 */
export type CountryFeature = Feature<Geometry, { readonly name: string }>;

interface CountriesTopology extends Topology {
  readonly objects: { readonly countries: GeometryCollection<{ name: string }> };
}

let cached: readonly CountryFeature[] | undefined;

/** Every country outline, converted from TopoJSON once. */
export function countries(): readonly CountryFeature[] {
  if (cached === undefined) {
    const topology = atlas as unknown as CountriesTopology;
    const collection = feature(topology, topology.objects.countries) as FeatureCollection<
      Geometry,
      { name: string }
    >;
    cached = collection.features;
  }
  return cached;
}
