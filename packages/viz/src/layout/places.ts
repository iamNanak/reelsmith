import { CITIES } from './cities.js';
import { countries, type CountryFeature } from './world-atlas.js';

/** A place name resolved to something the map can draw. */
export type Place =
  | { readonly kind: 'country'; readonly name: string; readonly feature: CountryFeature }
  | {
      readonly kind: 'city';
      readonly name: string;
      readonly coordinates: readonly [number, number];
    };

/** Spoken or common names for the atlas's country names. */
const COUNTRY_ALIASES: Readonly<Record<string, string>> = {
  usa: 'United States of America',
  us: 'United States of America',
  'u.s.': 'United States of America',
  'u.s.a.': 'United States of America',
  america: 'United States of America',
  'united states': 'United States of America',
  'the us': 'United States of America',
  uk: 'United Kingdom',
  'u.k.': 'United Kingdom',
  britain: 'United Kingdom',
  'great britain': 'United Kingdom',
  england: 'United Kingdom',
  scotland: 'United Kingdom',
  uae: 'United Arab Emirates',
  emirates: 'United Arab Emirates',
  korea: 'South Korea',
  'czech republic': 'Czechia',
  holland: 'Netherlands',
  'the netherlands': 'Netherlands',
  'ivory coast': "Côte d'Ivoire",
  drc: 'Dem. Rep. Congo',
  'north macedonia': 'Macedonia',
  'bosnia and herzegovina': 'Bosnia and Herz.',
  bosnia: 'Bosnia and Herz.',
  'dominican republic': 'Dominican Rep.',
  'south sudan': 'S. Sudan',
  'east timor': 'Timor-Leste',
  eswatini: 'eSwatini',
  swaziland: 'eSwatini',
  burma: 'Myanmar',
  türkiye: 'Turkey',
  turkiye: 'Turkey',
};

function key(name: string): string {
  return name.trim().toLowerCase().normalize('NFC');
}

let index: ReadonlyMap<string, Place> | undefined;

function placeIndex(): ReadonlyMap<string, Place> {
  if (index !== undefined) return index;
  const map = new Map<string, Place>();
  for (const [name, coordinates] of Object.entries(CITIES)) {
    map.set(key(name), { kind: 'city', name, coordinates });
  }
  for (const country of countries()) {
    map.set(key(country.properties.name), {
      kind: 'country',
      name: country.properties.name,
      feature: country,
    });
  }
  for (const [alias, name] of Object.entries(COUNTRY_ALIASES)) {
    const place = map.get(key(name));
    if (place !== undefined) map.set(alias, place);
  }
  index = map;
  return map;
}

/** The country or city with this name (case-insensitive, common aliases allowed). */
export function resolvePlace(name: string): Place | undefined {
  return placeIndex().get(key(name));
}

/** Every name resolvePlace knows, lower-cased: for suggestions and transcript matching. */
export function knownPlaceNames(): readonly string[] {
  return [...placeIndex().keys()];
}
