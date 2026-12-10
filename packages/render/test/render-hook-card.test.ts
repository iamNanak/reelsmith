import { describe, expect, it } from 'vitest';
import { isColour, lastFrame, pixel, presetPlan } from './caption-render-helpers.js';

/**
 * T4 smoke on the real engine: a hook card's preset Lottie is filled (lines, plates, palette)
 * and loads in Skottie. Front layer, placement and caption hiding: render-hook.test.ts.
 */
function hookPlan(hook: Record<string, unknown>) {
  const plan = presetPlan('two-lines');
  return { ...plan, style: { ...plan.style, slots: { ...plan.style.slots, hook } } };
}

describe('hook card on the real engine (T4 smoke)', () => {
  it('renders the filled hook from frame 0 and reports it as a cue event', async () => {
    const { frame, report } = await lastFrame(hookPlan({ text: 'WAIT', palette: 'lime' }), {
      frameCount: 1,
    });
    expect(report.cueEvents.find((event) => event.slot === 'hook')).toMatchObject({
      id: 'hook',
      startMs: 0,
    });
    // One line, placed at "auto" → "upper" (520; no face track): line 1's plate (designed at
    // y 828) moves by 520 − 959 + 132 = −307 and is the lime palette colour.
    expect(isColour(pixel(frame, 540 - 115, 521), [198, 255, 0], 3)).toBe(true);
    // Lines 2 and 3 are unused: their plates (now at y 653 and 785) are hidden.
    expect(isColour(pixel(frame, 540 - 115, 653), [198, 255, 0], 3)).toBe(false);
    expect(isColour(pixel(frame, 540 - 115, 785), [198, 255, 0], 3)).toBe(false);
  });
});
