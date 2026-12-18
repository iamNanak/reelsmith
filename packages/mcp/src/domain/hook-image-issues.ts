import type { EditPlan, PlanIssue } from '@reelsmith/schema';
import { warn } from './limit-kit.js';

/**
 * The hook card's picture (`style.slots.hook.image`, motion item #13) when it names a file:
 * warns HOOK_IMAGE_MISSING when the file is not there or is not a PNG, JPG or WebP, as the
 * render would draw the hook without it. An emoji picture is left to the render, which reports
 * a missing emoji pack itself. Pure: the caller says which paths exist. Warnings only.
 */
const AT = { code: 'HOOK_IMAGE_MISSING', path: 'style.slots.hook.image' };
const IMAGE_FILE = /\.(png|jpe?g|webp)$/iu;

/** A leading "/" or a Windows drive is a file path; anything else is an emoji. */
function isFilePath(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(value);
}

function hookImage(plan: EditPlan): string | undefined {
  const hook: unknown = plan.style.slots['hook'];
  if (typeof hook !== 'object' || hook === null) return undefined;
  const { image } = hook as Record<string, unknown>;
  return typeof image === 'string' ? image : undefined;
}

export function hookImageIssues(plan: EditPlan, exists: (path: string) => boolean): PlanIssue[] {
  const image = hookImage(plan);
  if (image === undefined || !isFilePath(image)) return [];
  if (exists(image) && IMAGE_FILE.test(image)) return [];
  return [
    warn(
      AT,
      `The hook picture ${image} was not found or is not a PNG, JPG or WebP file, so the hook would show without it.`,
      'Point `image` at a PNG, JPG or WebP file that exists, use an emoji, or drop `image`.',
    ),
  ];
}

/** The hook picture's file path, when it names one (for the caller to check it exists). */
export function hookImageFile(plan: EditPlan): string | undefined {
  const image = hookImage(plan);
  return image !== undefined && isFilePath(image) ? image : undefined;
}
