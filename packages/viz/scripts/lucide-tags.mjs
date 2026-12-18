// Refreshes src/domain/icons/lucide-tags.json: the Lucide tag index (icon name -> search words)
// from lucide-static, checked against a pinned sha256. Run by hand after bumping `lucide`:
//   node packages/viz/scripts/lucide-tags.mjs
// Bump VERSION to match `lucide` in package.json and write the new file's sha256 into SHA256.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const VERSION = '1.94.0';
const SHA256 = 'bb88bcdfbbf6c162da5293216f4c2dd2c4f4c03a32e5fa37edf1066c4a7bbc1e';
const URL_TAGS = `https://unpkg.com/lucide-static@${VERSION}/tags.json`;
const OUT = new URL('../src/domain/icons/lucide-tags.json', import.meta.url);

const response = await fetch(URL_TAGS);
if (!response.ok) {
  console.error(`GET ${URL_TAGS} failed: ${String(response.status)}`);
  process.exit(1);
}
const bytes = Buffer.from(await response.arrayBuffer());
const sha = createHash('sha256').update(bytes).digest('hex');
if (sha !== SHA256) {
  console.error(`sha256 mismatch for ${URL_TAGS}: got ${sha}, expected ${SHA256}`);
  process.exit(1);
}
const tags = JSON.parse(bytes.toString('utf8'));
const sorted = Object.fromEntries(
  Object.keys(tags)
    .sort()
    .map((name) => [name, tags[name]]),
);
await writeFile(OUT, JSON.stringify(sorted));
console.log(`Wrote ${String(Object.keys(sorted).length)} icons to ${OUT.pathname}`);
