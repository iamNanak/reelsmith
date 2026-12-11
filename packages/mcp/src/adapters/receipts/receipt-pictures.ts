import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Receipt } from '../../domain/receipt.js';
import { pictureType } from '../../domain/receipt-pictures.js';
import type { GetBytes } from './receipt-http.js';

/** A lead picture is shown large; a site icon small. */
const MAX_BYTES = { image: 6_000_000, logo: 400_000 } as const;

export interface PictureJob {
  readonly bytes: GetBytes;
  readonly dir: string;
  /** The record's file name without `.json`. */
  readonly stem: string;
  readonly signal?: AbortSignal | undefined;
}

async function savePicture(
  job: PictureJob,
  which: 'image' | 'logo',
  url: string | undefined,
): Promise<string | undefined> {
  if (url === undefined) return undefined;
  const got = await job.bytes(url, { maxBytes: MAX_BYTES[which], signal: job.signal });
  if (!got.ok) return undefined;
  const type = pictureType(got.value);
  if (type === undefined) return undefined;
  const path = join(job.dir, `${job.stem}-${which}.${type}`);
  await mkdir(job.dir, { recursive: true });
  await writeFile(`${path}.part`, got.value);
  await rename(`${path}.part`, path);
  return path;
}

/**
 * The receipt's lead picture and site icon saved beside its record. A picture that cannot be
 * read, or is not JPEG, PNG or WebP (an .ico, an SVG), is left out: the card works without it.
 */
export async function withPictures(receipt: Receipt, job: PictureJob): Promise<Receipt> {
  const image = await savePicture(job, 'image', receipt.imageUrl);
  const logo = await savePicture(job, 'logo', receipt.logoUrl);
  return {
    ...receipt,
    ...(image === undefined ? {} : { image }),
    ...(logo === undefined ? {} : { logo }),
  };
}
