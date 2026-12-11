import type { PlanIssue } from '@reelsmith/schema';
import type { FramePasses } from './frame-passes.js';
import { fallbackIssue } from './visual-fallbacks.js';

function warning(code: string, message: string): PlanIssue {
  return { severity: 'warning', code, path: '', message };
}

/** The passes' own warnings, counted while the frames were drawn. */
export function passIssues(passes: FramePasses): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const misses = passes.maskMisses;
  if (misses > 0) {
    const message = `${String(misses)} frames had no person mask, so the cue covers the speaker there.`;
    issues.push(warning('MASK_UNAVAILABLE', message));
  }
  if (passes.missingImages.length > 0) {
    const message = `Visual images not found, so they were skipped: ${passes.missingImages.join(', ')}.`;
    issues.push(warning('VISUAL_IMAGE_MISSING', message));
  }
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
  const fallback = fallbackIssue(passes.visualFallbacks);
  return fallback === undefined ? issues : [...issues, fallback];
}
