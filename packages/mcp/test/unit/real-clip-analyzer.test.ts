import { engineError, err, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  createRealClipAnalyzer,
  type AnalyzeEngine,
} from '../../src/adapters/real/real-clip-analyzer.adapter.js';
import type { LogFields, Logger } from '../../src/ports/logger.port.js';
import { exampleAnalysis } from '../fixtures.js';

describe('real ClipAnalyzer adapter', () => {
  it('passes the request (language included) through and logs analyze warnings', async () => {
    const seen: Parameters<AnalyzeEngine['analyzeClip']>[0][] = [];
    const engine: AnalyzeEngine = {
      analyzeClip: (req) => {
        seen.push(req);
        req.onWarning?.(engineError('TOOL_MISSING', 'Vision helper not built', 'build it'));
        return Promise.resolve(ok(exampleAnalysis()));
      },
    };
    const warnings: { message: string; fields: LogFields | undefined }[] = [];
    const logger: Logger = {
      info: () => undefined,
      warn: (message, fields) => warnings.push({ message, fields }),
      error: () => undefined,
    };
    const result = await createRealClipAnalyzer({ engine, logger }).analyze({
      path: '/clips/take1.mov',
      workDir: '/home/.work',
      language: 'hi',
    });
    expect(result.ok).toBe(true);
    expect(seen[0]).toMatchObject({
      path: '/clips/take1.mov',
      workDir: '/home/.work',
      language: 'hi',
    });
    expect(warnings).toEqual([
      {
        message: 'analyze warning',
        fields: {
          path: '/clips/take1.mov',
          code: 'TOOL_MISSING',
          message: 'Vision helper not built',
          hint: 'build it',
        },
      },
    ]);
  });

  const models = {
    models: [
      { id: 'whisper-base', file: 'ggml-base.bin' },
      { id: 'whisper-base.en', file: 'ggml-base.en.bin' },
      { id: 'blazeface-short-range', file: 'blazeface-short-range.onnx' },
    ],
  };
  const logger: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };

  it('forwards warnings to the caller, with the install_assets call for a missing model', async () => {
    const engine: AnalyzeEngine = {
      analyzeClip: (req) => {
        req.onWarning?.(
          engineError(
            'MODEL_MISSING',
            'The blazeface-short-range model is not downloaded. It is 0 MB (Apache-2.0).',
            'Download it with: curl …',
          ),
        );
        req.onWarning?.(engineError('TOOL_MISSING', 'Vision helper not built', 'build it'));
        return Promise.resolve(ok(exampleAnalysis()));
      },
    };
    const got: string[] = [];
    const analyzer = createRealClipAnalyzer({ engine, logger, models });
    await analyzer.analyze({
      path: '/clips/take1.mov',
      workDir: '/home/.work',
      onWarning: (warning) => got.push(`${warning.code}: ${warning.hint ?? ''}`),
    });
    expect(got).toEqual([
      'MODEL_MISSING: Tell the user the download size, then call install_assets {"ids":["model:blazeface-short-range"]} and call analyze again.',
      'TOOL_MISSING: build it',
    ]);
  });

  it('gives a failed analysis (whisper model missing) the exact model to install', async () => {
    const engine: AnalyzeEngine = {
      analyzeClip: () =>
        Promise.resolve(
          err(engineError('MODEL_MISSING', 'The whisper-base.en model is not downloaded.', 'curl')),
        ),
    };
    const result = await createRealClipAnalyzer({ engine, logger, models }).analyze({
      path: '/clips/take1.mov',
      workDir: '/home/.work',
    });
    expect(!result.ok && result.error.hint).toContain('{"ids":["model:whisper-base.en"]}');
    const damaged = engineError('MODEL_MISSING', '/m/ggml-base.bin failed its checksum.', 'curl');
    const other = createRealClipAnalyzer({
      engine: { analyzeClip: () => Promise.resolve(err(damaged)) },
      logger,
      models,
    });
    const again = await other.analyze({ path: '/c.mov', workDir: '/w' });
    expect(!again.ok && again.error.hint).toContain('{"ids":["model:whisper-base"]}');
  });
});
