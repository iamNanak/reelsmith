import { describe, expect, it } from 'vitest';
import { createFakeFramePixels } from '../../src/adapters/fakes/fake-broll-research.js';
import { noteLoopCheck } from '../../src/container-research.js';
import type { Logger } from '../../src/ports/logger.port.js';

function recorder(): { logger: Logger; lines: string[] } {
  const lines: string[] = [];
  const push = (message: string) => {
    lines.push(message);
  };
  return { logger: { info: push, warn: push, error: push }, lines };
}

describe('noteLoopCheck', () => {
  it('says once that the loop check is off in real mode without a reel frame reader', () => {
    const { logger, lines } = recorder();
    noteLoopCheck({ logger }, 'real');
    expect(lines).toEqual([expect.stringContaining('loop check is off')]);
  });

  it('is quiet with a reader, and in fake mode', () => {
    const { logger, lines } = recorder();
    noteLoopCheck({ logger, framePixels: createFakeFramePixels() }, 'real');
    noteLoopCheck({ logger }, 'fake');
    expect(lines).toEqual([]);
  });
});
