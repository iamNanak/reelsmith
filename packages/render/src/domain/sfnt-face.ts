/**
 * Reads what a TrueType/OpenType file says about itself: its family name (typographic family,
 * name ID 16, else name ID 1), its OS/2 weight class, and whether it is a variable font. Used
 * to register a style's own font files under their real family names.
 */
export interface SfntFace {
  readonly family: string;
  readonly weight: number;
  readonly variable: boolean;
}

interface TableRef {
  readonly offset: number;
  readonly length: number;
}

const WINDOWS = 3;
const MAC = 1;
const US_ENGLISH = 0x409;

function tableDirectory(view: DataView): Map<string, TableRef> {
  const tables = new Map<string, TableRef>();
  const count = view.getUint16(4);
  for (let i = 0; i < count; i += 1) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((j) => view.getUint8(at + j)));
    tables.set(tag, { offset: view.getUint32(at + 8), length: view.getUint32(at + 12) });
  }
  return tables;
}

interface NameRecord {
  readonly id: number;
  /** Windows UTF-16 (true) or Mac Roman (false). */
  readonly utf16: boolean;
  readonly at: number;
  readonly length: number;
}

/** Windows names in US English (UTF-16) and Mac Roman English ones. */
function isEnglish(platform: number, encoding: number, language: number): boolean {
  if (platform === WINDOWS) return (encoding === 1 || encoding === 10) && language === US_ENGLISH;
  return platform === MAC && encoding === 0 && language === 0;
}

/** A US English Windows record or a Mac Roman one; undefined for every other kind. */
function nameRecord(view: DataView, at: number, strings: number): NameRecord | undefined {
  const platform = view.getUint16(at);
  if (!isEnglish(platform, view.getUint16(at + 2), view.getUint16(at + 4))) return undefined;
  return {
    id: view.getUint16(at + 6),
    utf16: platform === WINDOWS,
    at: strings + view.getUint16(at + 10),
    length: view.getUint16(at + 8),
  };
}

function decode(view: DataView, record: NameRecord): string {
  const codes: number[] = [];
  const step = record.utf16 ? 2 : 1;
  for (let i = 0; i + step <= record.length; i += step) {
    const at = record.at + i;
    codes.push(record.utf16 ? view.getUint16(at) : view.getUint8(at));
  }
  return String.fromCharCode(...codes);
}

/** Name ID → string, English Windows names first, Mac Roman ones as a fallback. */
function names(view: DataView, table: TableRef): Map<number, string> {
  const found = new Map<number, string>();
  const count = view.getUint16(table.offset + 2);
  const strings = table.offset + view.getUint16(table.offset + 4);
  for (let i = 0; i < count; i += 1) {
    const record = nameRecord(view, table.offset + 6 + i * 12, strings);
    if (record === undefined || (found.has(record.id) && !record.utf16)) continue;
    found.set(record.id, decode(view, record));
  }
  return found;
}

/** Undefined when the bytes are not a readable sfnt font. */
export function readSfntFace(bytes: Uint8Array): SfntFace | undefined {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tables = tableDirectory(view);
    const os2 = tables.get('OS/2');
    const name = tables.get('name');
    if (os2 === undefined || name === undefined) return undefined;
    const ids = names(view, name);
    const family = ids.get(16) ?? ids.get(1);
    if (family === undefined || family.length === 0) return undefined;
    return { family, weight: view.getUint16(os2.offset + 4), variable: tables.has('fvar') };
  } catch {
    return undefined;
  }
}

/** OS/2 version 2 and later carry sCapHeight, at byte 88. */
const CAP_HEIGHT_AT = 88;

/**
 * The capital height (OS/2 sCapHeight) as a share of the em; undefined when the font has no
 * such field (OS/2 before version 2, or 0) or the bytes are not a readable sfnt font.
 */
export function readCapHeight(bytes: Uint8Array): number | undefined {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tables = tableDirectory(view);
    const os2 = tables.get('OS/2');
    const head = tables.get('head');
    if (os2 === undefined || head === undefined || view.getUint16(os2.offset) < 2) return undefined;
    const capHeight = view.getInt16(os2.offset + CAP_HEIGHT_AT);
    const unitsPerEm = view.getUint16(head.offset + 18);
    return capHeight > 0 && unitsPerEm > 0 ? capHeight / unitsPerEm : undefined;
  } catch {
    return undefined;
  }
}

/** A font's line metrics as shares of the em. */
export interface LineMetrics {
  /** hhea ascender. */
  readonly ascentEm: number;
  /** |hhea descender|. */
  readonly descentEm: number;
}

/**
 * The font's hhea ascender and |descender| as shares of the em; undefined when the font has no
 * hhea or head table or the bytes are not a readable sfnt font. The caption band assumes caption
 * fonts stay within its bound (style:check enforces that).
 */
export function readLineMetrics(bytes: Uint8Array): LineMetrics | undefined {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tables = tableDirectory(view);
    const hhea = tables.get('hhea');
    const head = tables.get('head');
    if (hhea === undefined || head === undefined) return undefined;
    const unitsPerEm = view.getUint16(head.offset + 18);
    if (unitsPerEm === 0) return undefined;
    return {
      ascentEm: view.getInt16(hhea.offset + 4) / unitsPerEm,
      descentEm: Math.abs(view.getInt16(hhea.offset + 6)) / unitsPerEm,
    };
  } catch {
    return undefined;
  }
}
