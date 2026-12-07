import { inflateRawSync } from 'node:zlib';
import { err, ok, type Result } from '@reelsmith/schema';

/**
 * Reads one named entry out of a zip held in memory (stored or deflated; no ZIP64, no
 * encryption). Enough for upstream release zips such as rsms/inter's; the caller checks the
 * entry's sha256, so a damaged or hostile zip can at worst fail.
 */
const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const EOCD_MIN = 22;
const MAX_COMMENT = 0xffff;

interface CentralEntry {
  readonly method: number;
  readonly compressed: number;
  readonly size: number;
  readonly localOffset: number;
}

function findEndRecord(zip: Buffer): number | undefined {
  const lowest = Math.max(0, zip.length - EOCD_MIN - MAX_COMMENT);
  for (let at = zip.length - EOCD_MIN; at >= lowest; at -= 1) {
    if (zip.readUInt32LE(at) === EOCD) return at;
  }
  return undefined;
}

function findCentral(zip: Buffer, name: string): CentralEntry | undefined {
  const end = findEndRecord(zip);
  if (end === undefined) return undefined;
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count && at + 46 <= zip.length; i += 1) {
    if (zip.readUInt32LE(at) !== CENTRAL) return undefined;
    const nameLength = zip.readUInt16LE(at + 28);
    const skip = 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (zip.toString('utf8', at + 46, at + 46 + nameLength) === name) {
      return {
        method: zip.readUInt16LE(at + 10),
        compressed: zip.readUInt32LE(at + 20),
        size: zip.readUInt32LE(at + 24),
        localOffset: zip.readUInt32LE(at + 42),
      };
    }
    at += skip;
  }
  return undefined;
}

function entryData(zip: Buffer, entry: CentralEntry): Buffer | undefined {
  const at = entry.localOffset;
  if (at + 30 > zip.length || zip.readUInt32LE(at) !== LOCAL) return undefined;
  const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
  const end = start + entry.compressed;
  return end > zip.length ? undefined : zip.subarray(start, end);
}

/** The entry's bytes; an error when it is missing, larger than `maxBytes` or unreadable. */
export function readZipEntry(zip: Buffer, name: string, maxBytes: number): Result<Buffer, string> {
  const entry = zip.length < EOCD_MIN ? undefined : findCentral(zip, name);
  if (entry === undefined) return err(`${name} is not in the zip`);
  if (entry.size > maxBytes) return err(`${name} is larger than expected`);
  const data = entryData(zip, entry);
  if (data === undefined) return err(`${name} is damaged in the zip`);
  if (entry.method === 0) return ok(Buffer.from(data));
  if (entry.method !== 8) return err(`${name} uses an unsupported zip method`);
  try {
    return ok(inflateRawSync(data, { maxOutputLength: Math.max(1, maxBytes) }));
  } catch {
    return err(`${name} could not be inflated`);
  }
}
