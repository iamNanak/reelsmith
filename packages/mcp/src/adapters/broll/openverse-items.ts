import { z } from 'zod';
import type { BrollCandidate } from '../../ports/broll-library.port.js';

/** Openverse licence codes we accept, and how we name them. Everything else is refused. */
const FREE_LICENCES: Readonly<Record<string, string>> = {
  cc0: 'CC0 1.0',
  pdm: 'Public Domain Mark 1.0',
};

/** Pictures smaller than this on their short side look soft once filled to a reel frame. */
const MIN_SHORT_SIDE = 600;
const NOT_PICTURES = /\.(?:svg|gif|tiff?|pdf)(?:$|\?)/iu;

const ItemSchema = z.object({
  id: z.string().regex(/^[0-9a-f-]{36}$/u),
  title: z.string().nullish(),
  url: z.url(),
  creator: z.string().nullish(),
  license: z.string(),
  license_url: z.string().nullish(),
  foreign_landing_url: z.string().nullish(),
  provider: z.string().nullish(),
  width: z.number().nullish(),
  height: z.number().nullish(),
  filetype: z.string().nullish(),
  tags: z.array(z.looseObject({ name: z.string() })).nullish(),
});

export type OpenverseItem = z.infer<typeof ItemSchema>;

const ResultsSchema = z.object({ results: z.array(z.unknown()) });

/** One Openverse image record, or undefined when it is malformed. */
export function parseItem(value: unknown): OpenverseItem | undefined {
  const parsed = ItemSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** True for a CC0 / public-domain raster picture big enough to fill a frame. */
export function usable(item: OpenverseItem): boolean {
  if (FREE_LICENCES[item.license] === undefined) return false;
  if (NOT_PICTURES.test(item.url) || /^(?:svg|gif|tiff?)$/iu.test(item.filetype ?? ''))
    return false;
  const short = Math.min(item.width ?? MIN_SHORT_SIDE, item.height ?? MIN_SHORT_SIDE);
  return short >= MIN_SHORT_SIDE;
}

export function toCandidate(item: OpenverseItem): BrollCandidate {
  return {
    id: `openverse:${item.id}`,
    source: 'openverse',
    title: item.title?.trim() || 'Untitled',
    licence: FREE_LICENCES[item.license] ?? item.license,
    ...(item.creator ? { creator: item.creator } : {}),
    ...(item.license_url ? { licenceUrl: item.license_url } : {}),
    ...(item.foreign_landing_url ? { sourcePage: item.foreign_landing_url } : {}),
    ...sizeAndTags(item),
  };
}

function sizeAndTags(item: OpenverseItem): Pick<BrollCandidate, 'width' | 'height' | 'tags'> {
  return {
    ...(item.width ? { width: item.width } : {}),
    ...(item.height ? { height: item.height } : {}),
    ...(item.tags?.length ? { tags: item.tags.slice(0, 20).map((t) => t.name) } : {}),
  };
}

/** The usable candidates in a search response, in Openverse's order; [] when it is not one. */
export function searchCandidates(json: unknown, limit: number): BrollCandidate[] {
  const parsed = ResultsSchema.safeParse(json);
  if (!parsed.success) return [];
  return parsed.data.results
    .map(parseItem)
    .filter((item): item is OpenverseItem => item !== undefined && usable(item))
    .slice(0, limit)
    .map(toCandidate);
}
