// Which folder of styles the server should read for a style id: REELSMITH_STYLES_DIR when set,
// else the repo's styles/, else render's test fixtures (where billboard-fixture lives).
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const FIXTURE_STYLES = 'packages/render/test/fixtures/static-style';

export function stylesDirFor(
  styleId: string,
  root: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const fromEnv = env['REELSMITH_STYLES_DIR'];
  if (fromEnv !== undefined && fromEnv.trim() !== '') return fromEnv;
  const candidates = [join(root, 'styles'), join(root, FIXTURE_STYLES)];
  return candidates.find((dir) => existsSync(join(dir, styleId))) ?? join(root, 'styles');
}
