const MAX_ID_LENGTH = 40;

/**
 * A StyleProfile id from the name the user gave it: "Ali Abdaal's reels" → "ali-abdaal-s-reels".
 * Ids are 1–40 lowercase letters, digits or dashes (schema IdSchema).
 */
export function profileIdFromName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_ID_LENGTH)
    .replace(/-+$/, '');
  return slug === '' ? 'style' : slug;
}
