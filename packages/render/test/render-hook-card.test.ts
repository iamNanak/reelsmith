import { describe, expect, it } from 'vitest';
import { isColour, lastFrame, pixel, presetPlan } from './caption-render-helpers.js';

/**
 * T4 smoke on the real engine: a hook card's preset Lottie is filled (lines, plates, palette)
 * and loads in Skottie. Painting it in front of the speaker (T6) and placing it (T8) come later;
 * until then it is drawn where the template puts line 1, like any other cue.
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
    // Line 1's plate (designed at y 828, x 540 ± its width) is the lime palette colour.
    expect(isColour(pixel(frame, 540 - 150, 828), [198, 255, 0], 3)).toBe(true);
    // Line 3 is unused: its plate (y 1092) is hidden.
    expect(isColour(pixel(frame, 540 - 150, 1092), [198, 255, 0], 3)).toBe(false);
  });
});
