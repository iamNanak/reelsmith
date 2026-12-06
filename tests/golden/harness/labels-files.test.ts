// Every hand-made labels.txt next to a golden clip must parse (see LABELS.md).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { goldenDir, readManifest } from '../manifest.js';
import { parseAudacityLabels } from './checks/labels.js';

const labelled = readManifest()
  .clips.map((clip) => ({ id: clip.id, file: join(goldenDir, 'clips', clip.id, 'labels.txt') }))
  .filter((entry) => existsSync(entry.file));

describe.skipIf(labelled.length === 0)('golden labels.txt files', () => {
  it.each(labelled)('$id labels.txt parses', ({ file }) => {
    const parsed = parseAudacityLabels(readFileSync(file, 'utf8'));

    expect(parsed.ok ? '' : parsed.error).toBe('');
  });
});
