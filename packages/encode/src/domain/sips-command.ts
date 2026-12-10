/** Arguments for macOS `sips` to turn an image (HEIC) into a PNG. Paths stay whole arguments. */
export function sipsArgs(input: string, output: string): string[] {
  return ['-s', 'format', 'png', input, '--out', output];
}
