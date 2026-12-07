import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { z } from 'zod';

/**
 * The font library's index (`assets/fonts/library/index.json`): every family by its real
 * name, with one static file per weight. Files are relative to the library folder. `bundled`
 * families ship in `assets/fonts/library/`; the others download on demand from their pinned
 * upstream `url` (a zip `archive` when upstream only ships one) into the asset store.
 */
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);

const DownloadFields = {
  url: z.url({ protocol: /^https$/ }),
  sha256: SHA256,
  size: z.number().int().positive(),
  archive: z
    .strictObject({ entry: z.string().min(1), sha256: SHA256, size: z.number().int().positive() })
    .optional(),
};

const FaceSchema = z.strictObject({
  weight: z.number().int().min(100).max(900),
  file: z.string().regex(/^[a-z0-9-]+\/[A-Za-z0-9-]+\.(ttf|otf)$/),
  ...DownloadFields,
});

const LicenseFileSchema = z.strictObject({
  file: z.string().regex(/^[a-z0-9-]+\/(OFL|LICENSE)\.txt$/),
  ...DownloadFields,
});

const FamilySchema = z
  .strictObject({
    family: z.string().min(1),
    category: z.enum(['sans', 'display', 'serif', 'hand', 'mono']),
    scripts: z.array(z.enum(['latin', 'devanagari'])).min(1),
    license: z.enum(['OFL-1.1', 'Apache-2.0']),
    /** Ships with Reelsmith; the others are downloaded on demand. */
    bundled: z.boolean(),
    sourcePage: z.url({ protocol: /^https$/ }),
    licenseFile: LicenseFileSchema,
    faces: z.array(FaceSchema).min(1),
  })
  .refine(
    (family) => new Set(family.faces.map((face) => face.weight)).size === family.faces.length,
    {
      error: 'Each weight may appear only once per family.',
    },
  );

const FontLibraryIndexSchema = z
  .strictObject({ version: z.literal(1), families: z.array(FamilySchema) })
  .refine(
    (index) =>
      new Set(index.families.map((family) => family.family.toLowerCase())).size ===
      index.families.length,
    { error: 'Each family may appear only once.' },
  );

export type FontLibraryIndex = z.infer<typeof FontLibraryIndexSchema>;
export type LibraryFamily = FontLibraryIndex['families'][number];
export type FontCategory = LibraryFamily['category'];
export type FontScript = LibraryFamily['scripts'][number];
export type LibraryFace = LibraryFamily['faces'][number];

/** FONT_INDEX_INVALID when the index does not match the schema. */
export function parseFontLibraryIndex(json: unknown): Result<FontLibraryIndex, EngineError> {
  const parsed = FontLibraryIndexSchema.safeParse(json);
  if (parsed.success) return ok(parsed.data);
  const first = parsed.error.issues[0];
  const where =
    first === undefined ? '' : ` at ${first.path.join('.') || 'the top'}: ${first.message}`;
  return err(
    engineError(
      'FONT_INDEX_INVALID',
      `The font library index is invalid${where}.`,
      'Reinstall Reelsmith; the font library ships with @reelsmith/render.',
    ),
  );
}
