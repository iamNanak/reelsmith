/** Reading public page metadata and embed HTML without a DOM: tags, entities, JSON-LD. */

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

/** `&amp;`, `&#39;` and `&#x2019;` decoded; unknown names kept as written. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (whole, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X'))
      return String.fromCodePoint(parseInt(code.slice(2), 16));
    if (code.startsWith('#')) return String.fromCodePoint(Number(code.slice(1)));
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Visible text of an HTML fragment: `<br>` as a space, tags dropped, whitespace collapsed. */
export function plainText(html: string): string {
  const text = html.replace(/<br\s*\/?>/giu, ' ').replace(/<[^>]*>/gu, '');
  return decodeEntities(text).replace(/\s+/gu, ' ').trim();
}

function attr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'iu').exec(tag);
  const value = match?.[2] ?? match?.[3];
  return value === undefined ? undefined : decodeEntities(value).trim();
}

/** `<meta property|name=… content=…>` values by key (lower case), first one wins. */
export function metaTags(html: string): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/giu)) {
    const key = (
      attr(tag, 'property') ??
      attr(tag, 'name') ??
      attr(tag, 'itemprop')
    )?.toLowerCase();
    const content = attr(tag, 'content');
    if (key !== undefined && content !== undefined && content !== '' && !out.has(key))
      out.set(key, content);
  }
  return out;
}

/** `<link rel=… href=…>` tags: rel (lower case), href, type and sizes. */
export function linkTags(
  html: string,
): { rel: string; href: string; type?: string; sizes?: string }[] {
  return [...html.matchAll(/<link\b[^>]*>/giu)].flatMap(([tag]) => {
    const rel = attr(tag, 'rel')?.toLowerCase();
    const href = attr(tag, 'href');
    if (rel === undefined || href === undefined || href === '') return [];
    const type = attr(tag, 'type');
    const sizes = attr(tag, 'sizes');
    return [
      {
        rel,
        href,
        ...(type === undefined ? {} : { type }),
        ...(sizes === undefined ? {} : { sizes }),
      },
    ];
  });
}

/** The page `<title>`. */
export function pageTitle(html: string): string | undefined {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/iu.exec(html);
  const text = match?.[1] === undefined ? '' : plainText(match[1]);
  return text === '' ? undefined : text;
}

type Json = Record<string, unknown>;

function asObjects(value: unknown): Json[] {
  if (Array.isArray(value)) return value.flatMap(asObjects);
  if (value === null || typeof value !== 'object') return [];
  const graph = (value as Json)['@graph'];
  return [value as Json, ...(graph === undefined ? [] : asObjects(graph))];
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Every JSON-LD object on the page (with `@graph` members), skipping blocks that do not parse. */
export function jsonLd(html: string): Json[] {
  const blocks = html.matchAll(
    /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/giu,
  );
  return [...blocks].flatMap(([, body]) => asObjects(parseJson(body ?? '')));
}

/** A JSON-LD field as text: a string, or a person/org's `name`. */
export function ldText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() === '' ? undefined : value.trim();
  if (Array.isArray(value)) return ldText(value[0]);
  if (value !== null && typeof value === 'object') return ldText((value as Json)['name']);
  return undefined;
}

/** The `@type` names of a JSON-LD object. */
export function ldTypes(object: Json): string[] {
  const type = object['@type'];
  if (typeof type === 'string') return [type];
  return Array.isArray(type) ? type.filter((t): t is string => typeof t === 'string') : [];
}
