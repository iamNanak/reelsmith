// Golden cases: one recipe per clip and style, in recipes/<clip>.<style>.recipe.json.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { err, ok, type Result } from '@reelsmith/schema';
import { goldenDir } from '../manifest.js';
import { RecipeSchema, type Recipe } from '../harness/recipe.js';

const RECIPES_DIR = join(goldenDir, 'recipes');

/** The clips `--set smoke` runs: a quick check before merging a render, encode or analyze change. */
export const SMOKE_SET: readonly string[] = [
  'talking-head-01',
  'fillers-pauses-02',
  'hinglish-hindi-01',
];

export interface GoldenCase {
  /** `<clip>.<style>`, also the folder name under expected/ and output/<run>/. */
  readonly id: string;
  readonly clipId: string;
  readonly style: string;
  readonly recipe: Recipe;
}

/** `<clip>.<style>.recipe.json`, or `<clip>.<style>.<variant>.recipe.json` for a second case. */
const FILE_NAME = /^([a-z0-9-]+)\.([a-z0-9-]+)(?:\.([a-z0-9-]+))?\.recipe\.json$/;

export function parseRecipeFile(name: string, text: string): Result<GoldenCase, string> {
  const match = FILE_NAME.exec(name);
  if (match?.[1] === undefined || match[2] === undefined)
    return err(`${name}: name it <clip>.<style>[.<variant>].recipe.json`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return err(`${name}: not valid JSON`);
  }
  const parsed = RecipeSchema.safeParse(raw);
  if (!parsed.success) return err(`${name}: ${parsed.error.message}`);
  const recipe = parsed.data;
  if (recipe.clip !== match[1] || recipe.style !== match[2])
    return err(`${name}: recipe says clip "${recipe.clip}" and style "${recipe.style}"`);
  return ok({
    id:
      match[3] === undefined
        ? `${recipe.clip}.${recipe.style}`
        : `${recipe.clip}.${recipe.style}.${match[3]}`,
    clipId: recipe.clip,
    style: recipe.style,
    recipe,
  });
}

/** Every recipe in the folder, sorted by file name; a broken recipe stops the run. */
export function loadCases(dir: string = RECIPES_DIR): GoldenCase[] {
  const names = readdirSync(dir)
    .filter((name) => name.endsWith('.recipe.json'))
    .sort();
  return names.map((name) => {
    const parsed = parseRecipeFile(name, readFileSync(join(dir, name), 'utf8'));
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.value;
  });
}

export interface Selection {
  readonly set: 'smoke' | 'all';
  readonly clip?: string | undefined;
  readonly style?: string | undefined;
}

export function selectCases<T extends Pick<GoldenCase, 'clipId' | 'style'>>(
  cases: readonly T[],
  selection: Selection,
): T[] {
  return cases.filter(
    (c) =>
      (selection.set === 'all' || SMOKE_SET.includes(c.clipId)) &&
      (selection.clip === undefined || c.clipId === selection.clip) &&
      (selection.style === undefined || c.style === selection.style),
  );
}
