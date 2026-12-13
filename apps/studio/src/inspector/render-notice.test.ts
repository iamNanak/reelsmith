import { describe, expect, it } from 'vitest';
import { endStatusText } from '../player/render-end.js';
import { renderNotice } from './render-notice.js';

describe('renderNotice (Export)', () => {
  it('idle and done: Render now, no note', () => {
    expect(renderNotice({ status: 'idle' }, 'p1')).toEqual({ button: 'Render now' });
    expect(renderNotice({ status: 'done', attemptPlanId: 'p1' }, 'p1')).toEqual({
      button: 'Render now',
    });
  });

  it('running: Rendering…', () => {
    expect(renderNotice({ status: 'running', attemptPlanId: 'p1' }, 'p1').button).toBe(
      'Rendering…',
    );
  });

  it('failed: the error stays, as an alert, and the button reads Try again', () => {
    const failed = {
      status: 'failed',
      error: 'CanvasKit could not make a raster surface',
      attemptPlanId: 'p1',
    } as const;
    expect(renderNotice(failed, 'p1')).toEqual({
      button: 'Try again',
      again: false,
      note: {
        text: 'The last render failed: CanvasKit could not make a raster surface',
        alert: true,
      },
    });
  });

  it('Try again repeats the same kind of render: a failed Render again forces again', () => {
    const failed = { status: 'failed', error: 'x', attemptPlanId: 'p1' } as const;
    expect(renderNotice({ ...failed, attemptForce: true }, 'p1').again).toBe(true);
    expect(renderNotice({ ...failed, attemptForce: false }, 'p1').again).toBe(false);
  });

  it('cancelled: a quiet note', () => {
    expect(renderNotice({ status: 'cancelled', attemptPlanId: 'p1' }, 'p1').note).toEqual({
      text: 'The last render was cancelled.',
      alert: false,
    });
  });

  it('after an edit, an old failure is not shown against the new plan', () => {
    expect(renderNotice({ status: 'failed', error: 'x', attemptPlanId: 'p1' }, 'p2')).toEqual({
      button: 'Render now',
    });
  });
});

describe('endStatusText (screen reader, when a render ends)', () => {
  it('never leaves the last stage ("Rendering: Encode") behind', () => {
    expect(endStatusText({ status: 'done' })).toBe('Render finished');
    expect(endStatusText({ status: 'cancelled' })).toBe('Render cancelled');
    expect(endStatusText({ status: 'failed', error: 'boom' })).toBe('Render failed: boom');
    expect(endStatusText({ status: 'failed' })).toBe('Render failed: unknown error');
  });
});
