// pnpm golden:sync [--tag golden-expected-v1] [--expected dir]
//   Downloads the approved expected/ set from the GitHub release and checks every sha256.
// pnpm golden:sync --pack <dir>
//   Lead only: prepares the release assets (re-shareable cases, flattened) for a manual upload.
//   Nothing is uploaded by this script; see tests/golden/README.md.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { goldenDir, readManifest } from '../manifest.js';
import { packRelease, syncExpected } from './sync-files.js';

const RELEASES = 'https://github.com/iamNanak/reelsmith/releases/download';
const DEFAULT_TAG = 'golden-expected-v1';

function shareable(caseId: string): boolean {
  const clipId = caseId.split('.')[0];
  return readManifest().clips.some((clip) => clip.id === clipId && clip.redistributable);
}

function downloader(tag: string) {
  return async (name: string): Promise<Buffer> => {
    const response = await fetch(`${RELEASES}/${tag}/${encodeURIComponent(name)}`);
    if (!response.ok)
      throw new Error(`${name}: download failed with HTTP ${String(response.status)}`);
    return Buffer.from(await response.arrayBuffer());
  };
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      tag: { type: 'string', default: DEFAULT_TAG },
      expected: { type: 'string' },
      pack: { type: 'string' },
    },
  });
  const expectedDir = resolve(values.expected ?? join(goldenDir, 'expected'));
  if (values.pack !== undefined) {
    const count = await packRelease({ expectedDir, outDir: resolve(values.pack), shareable });
    console.log(`packed   ${String(count)} files into ${resolve(values.pack)}`);
    return 0;
  }
  const synced = await syncExpected({ expectedDir, download: downloader(values.tag), shareable });
  if (!synced.ok) {
    console.error(synced.error);
    return 1;
  }
  console.log(`synced   ${String(synced.value)} files from ${values.tag} into ${expectedDir}`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
