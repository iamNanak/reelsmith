import { z } from 'zod';

/**
 * Text the viewer will see: trimmed, never blank, Unicode NFC (so Devanagari and
 * accented words compare equal however they were typed), and capped in length.
 */
export function visibleTextSchema(maxLength: number) {
  return z
    .string()
    .trim()
    .min(1, { error: 'must not be blank' })
    .max(maxLength, { error: `must be at most ${String(maxLength)} characters` })
    .transform((text) => text.normalize('NFC'));
}

const unixAbsolute = /^\//;
const windowsAbsolute = /^([A-Za-z]:[\\/]|\\\\)/;

/** An absolute file path. The MCP layer expands "~" and relative paths before validation. */
export const AbsolutePathSchema = z
  .string()
  .min(1)
  .refine((path) => unixAbsolute.test(path) || windowsAbsolute.test(path), {
    error: 'must be an absolute path (for example /Users/me/Desktop/take1.mov)',
  });
