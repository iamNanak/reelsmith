// Downloads the sample golden clips from the GitHub release and checks each sha256.
// Usage: pnpm golden:fetch            (skips clips that are already present and correct)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';

const RELEASE = 'https://github.com/iamNanak/reelsmith/releases/download/golden-clips-v1';
const goldenDir = import.meta.dirname;
const manifest = JSON.parse(readFileSync(join(goldenDir, 'manifest.json'), 'utf8'));

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isPresent(target, expected) {
  return existsSync(target) && sha256(readFileSync(target)) === expected;
}

async function fetchClip(clip) {
  const target = join(goldenDir, 'clips', clip.file);
  if (isPresent(target, clip.sha256)) {
    return `ok        ${clip.id} (already present)`;
  }
  const response = await fetch(`${RELEASE}/${clip.id}${extname(clip.file)}`);
  if (!response.ok) {
    throw new Error(`${clip.id}: download failed with HTTP ${String(response.status)}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== clip.sha256) {
    throw new Error(`${clip.id}: sha256 does not match the manifest; not saved`);
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
  return `fetched   ${clip.id}`;
}

for (const clip of manifest.clips) {
  if (!clip.redistributable) {
    console.log(`manual    ${clip.id}: licence forbids re-sharing; download it from`);
    console.log(`          ${clip.source}`);
    console.log(`          and save it as tests/golden/clips/${clip.file}`);
    continue;
  }
  console.log(await fetchClip(clip));
}
console.log('\nThese clips are samples for trying Reelsmith and running its tests.');
console.log('For real results, use your own vertical phone videos (see tests/golden/CLIPS.md).');
