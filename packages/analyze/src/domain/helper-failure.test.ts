import { describe, expect, it } from 'vitest';
import { classifyHelperFailure, type HelperFailure } from './helper-failure.js';

const HELPER = '/opt/rs/reelsmith-vision';

function classify(failure: Partial<HelperFailure>) {
  return classifyHelperFailure({ kind: 'exit', stderrTail: '', ...failure }, HELPER);
}

function errorLine(code: string, message: string): string {
  return `{"event":"start"}\n${JSON.stringify({ event: 'error', code, message })}\n`;
}

describe('classifyHelperFailure', () => {
  it('reports a missing helper as TOOL_MISSING with a build hint', () => {
    const error = classify({ kind: 'not-found' });
    expect(error.code).toBe('TOOL_MISSING');
    expect(error.hint).toContain('build-release.sh');
  });

  it('reports a helper that cannot be executed as TOOL_MISSING', () => {
    expect(classify({ kind: 'not-executable' }).code).toBe('TOOL_MISSING');
  });

  it('reads exit 137 with empty stderr as a Gatekeeper block, with the xattr hint', () => {
    const error = classify({ exitCode: 137, stderrTail: '  \n' });
    expect(error.code).toBe('HELPER_BLOCKED');
    expect(error.hint).toBe(`xattr -d com.apple.quarantine ${HELPER}`);
  });

  it('reads a SIGKILL with empty stderr as a Gatekeeper block too', () => {
    expect(classify({ kind: 'signal', signal: 'SIGKILL' }).code).toBe('HELPER_BLOCKED');
  });

  it('does not call 137 a block when the helper had already written stderr', () => {
    expect(classify({ exitCode: 137, stderrTail: '{"event":"start"}' }).code).toBe('MASK_FAILED');
  });

  it('maps exit 3 to UNSUPPORTED_OS', () => {
    const error = classify({
      exitCode: 3,
      stderrTail: errorLine('UNSUPPORTED_OS', 'Needs macOS 12.'),
    });
    expect(error.code).toBe('UNSUPPORTED_OS');
    expect(error.message).toContain('Needs macOS 12.');
  });

  it.each([4, 5])('maps exit %i to MASK_FAILED with the helper message', (exitCode) => {
    const error = classify({ exitCode, stderrTail: errorLine('VISION_FAILED', 'Vision broke.') });
    expect(error.code).toBe('MASK_FAILED');
    expect(error.message).toContain('VISION_FAILED');
    expect(error.message).toContain('Vision broke.');
  });

  it('maps exit 1 to MASK_FAILED and says it was an input/output failure', () => {
    const error = classify({ exitCode: 1, stderrTail: 'not json at all' });
    expect(error.code).toBe('MASK_FAILED');
    expect(error.message).toMatch(/input\/output/i);
  });

  it('maps any other exit code to MASK_FAILED', () => {
    expect(classify({ exitCode: 2 }).code).toBe('MASK_FAILED');
    expect(classify({ kind: 'signal', signal: 'SIGSEGV', stderrTail: 'x' }).code).toBe(
      'MASK_FAILED',
    );
  });

  it('maps an abort to ABORTED', () => {
    expect(classify({ kind: 'aborted' }).code).toBe('ABORTED');
  });
});
