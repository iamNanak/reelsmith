import { linkTags, metaTags } from './receipt-html.js';

export type PictureType = 'jpg' | 'png' | 'webp';

/** What the bytes are, from their first bytes: only formats render can draw. */
export function pictureType(bytes: Uint8Array): PictureType | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return 'png';
  const riff = String.fromCharCode(...bytes.subarray(0, 4));
  const webp = String.fromCharCode(...bytes.subarray(8, 12));
  return riff === 'RIFF' && webp === 'WEBP' ? 'webp' : undefined;
}

function absolute(href: string | undefined, page: URL): string | undefined {
  if (href === undefined) return undefined;
  try {
    const url = new URL(href, page);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

const DRAWABLE = /\.(png|jpe?g|webp)(\?|$)/iu;

/** The site icon render can draw: an apple-touch-icon (PNG), else a declared PNG/JPEG/WebP icon. */
function iconHref(html: string): readonly [string, string] | undefined {
  const links = linkTags(html);
  const touch = links.find((l) => l.rel.split(/\s+/u).includes('apple-touch-icon'));
  if (touch !== undefined) return [touch.href, '<link rel="apple-touch-icon">'];
  const icon = links.find(
    (l) =>
      l.rel.split(/\s+/u).includes('icon') &&
      (/image\/(png|jpe?g|webp)/iu.test(l.type ?? '') || DRAWABLE.test(l.href)),
  );
  return icon === undefined ? undefined : [icon.href, '<link rel="icon">'];
}

/** The page's lead picture and site icon URLs, with where each was read. */
export function pagePictures(
  html: string,
  page: URL,
): { imageUrl?: string; logoUrl?: string; fields: Record<string, string> } {
  const meta = metaTags(html);
  const og = meta.get('og:image') ?? meta.get('og:image:url');
  const lead = og === undefined ? meta.get('twitter:image') : og;
  const imageUrl = absolute(lead, page);
  const icon = iconHref(html);
  const logoUrl = absolute(icon?.[0], page);
  const fields: Record<string, string> = {};
  if (imageUrl !== undefined) fields['image'] = og === undefined ? 'twitter:image' : 'og:image';
  if (logoUrl !== undefined && icon !== undefined) fields['logo'] = icon[1];
  return {
    ...(imageUrl === undefined ? {} : { imageUrl }),
    ...(logoUrl === undefined ? {} : { logoUrl }),
    fields,
  };
}
