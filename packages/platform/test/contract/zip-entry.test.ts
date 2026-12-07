import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readZipEntry } from '../../src/adapters/zip-entry.adapter.js';
import { bytes, makeZip } from '../fixtures/asset-server.js';

const FONT = bytes(20_000, 4);
const ZIP = makeZip({ 'Inter-4.1/LICENSE.txt': Buffer.from('licence'), 'extras/ttf/A.ttf': FONT });
const CENTRAL = Buffer.from([0x50, 0x4b, 0x01, 0x02]);

describe('readZipEntry', () => {
  it('reads a deflated entry by its path', () => {
    const read = readZipEntry(ZIP, 'extras/ttf/A.ttf', FONT.length);
    expect(read.ok && read.value.equals(FONT)).toBe(true);
  });

  it('says when the entry is missing, too big or the data is not a zip', () => {
    expect(readZipEntry(ZIP, 'extras/ttf/B.ttf', 1e6)).toEqual({
      ok: false,
      error: 'extras/ttf/B.ttf is not in the zip',
    });
    expect(readZipEntry(ZIP, 'extras/ttf/A.ttf', 100)).toMatchObject({ ok: false });
    expect(readZipEntry(deflateRawSync(FONT), 'A.ttf', 1e6)).toMatchObject({ ok: false });
    expect(readZipEntry(Buffer.alloc(4), 'x', 1)).toMatchObject({ ok: false });
  });

  it('stops inflating at the size it expects, even when the zip lies about it', () => {
    const lying = Buffer.from(ZIP);
    const first = lying.indexOf(CENTRAL);
    const second = lying.indexOf(CENTRAL, first + 4);
    lying.writeUInt32LE(100, second + 24);
    expect(readZipEntry(lying, 'extras/ttf/A.ttf', 100)).toMatchObject({ ok: false });
  });
});
