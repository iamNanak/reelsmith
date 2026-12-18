import type { PlanIssue } from '@reelsmith/schema';
import type { FramePasses } from './frame-passes.js';
import { fallbackIssue } from './visual-fallbacks.js';

function warning(code: string, message: string): PlanIssue {
  return { severity: 'warning', code, path: '', message };
}

/** The hook picture that could not be found: the header drew its number without it. */
function hookImageIssue(missing: readonly string[]): PlanIssue | undefined {
  const ref = missing[0];
  if (ref === undefined) return undefined;
  const emoji = ref.startsWith('emoji:');
  return {
    severity: 'warning',
    code: 'HOOK_IMAGE_MISSING',
    path: 'style.slots.hook.image',
    message: `The hook picture ${emoji ? ref.slice('emoji:'.length) : ref} was not found, so the hook showed without it.`,
    hint: emoji
      ? 'Install the emoji pack with install_assets { "ids": ["emoji:noto"] }, or pick another emoji.'
      : 'Check the file is still there and is a PNG, JPG or WebP, or drop `image`.',
  };
}

/** Images the visuals named that were not found; an emoji among them asks for the pack. */
function missingImageIssue(missing: readonly string[]): PlanIssue | undefined {
  if (missing.length === 0) return undefined;
  const message = `Visual images not found, so they were skipped: ${missing.join(', ')}.`;
  const issue = warning('VISUAL_IMAGE_MISSING', message);
  if (!missing.some((ref) => ref.startsWith('emoji:'))) return issue;
  const hint =
    'Install the emoji pack with install_assets { "ids": ["emoji:noto"] }, then render again.';
  return { ...issue, hint };
}

/** The passes' own warnings, counted while the frames were drawn. */
export function passIssues(passes: FramePasses): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const misses = passes.maskMisses;
  if (misses > 0) {
    const message = `${String(misses)} frames had no person mask, so the cue covers the speaker there.`;
    issues.push(warning('MASK_UNAVAILABLE', message));
  }
  const images = missingImageIssue(passes.missingImages);
  if (images !== undefined) issues.push(images);
  if (passes.emptySplitFrames > 0) {
    const message = `${String(passes.emptySplitFrames)} split-screen frames had nothing to show in the top half, so it stayed black.`;
    issues.push(warning('SPLIT_PANEL_EMPTY', message));
  }
  if (passes.visualsInFront.length > 0) {
    const message = `No room behind the speaker kept visuals ${passes.visualsInFront.join(', ')} readable, so they are drawn in front of the speaker, clear of the face.`;
    issues.push(warning('VISUAL_OVER_SPEAKER', message));
  }
  if (passes.emojiNoRoom.length > 0) {
    const message = `No spot above the captions was clear of the face, so the emoji pops on words ${passes.emojiNoRoom.join(', ')} were skipped.`;
    issues.push(warning('EMOJI_NO_ROOM', message));
  }
  const hook = hookImageIssue(passes.hookImageMissing ?? []);
  if (hook !== undefined) issues.push(hook);
  issues.push(...(passes.faceCircleIssues ?? []));
  const fallback = fallbackIssue(passes.visualFallbacks);
  return fallback === undefined ? issues : [...issues, fallback];
}
