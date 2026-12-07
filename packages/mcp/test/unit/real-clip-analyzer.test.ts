import { engineError, ok } from '@reelsmith/schema';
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

  it('forwards warnings to the caller, with the models:fetch command for a missing ONNX model', async () => {
    const engine: AnalyzeEngine = {
      analyzeClip: (req) => {
        req.onWarning?.(
          engineError(
            'MODEL_MISSING',
            'The blazeface-short-range model is not downloaded.',
            'Download it with: curl …',
          ),
        );
        req.onWarning?.(engineError('TOOL_MISSING', 'Vision helper not built', 'build it'));
        return Promise.resolve(ok(exampleAnalysis()));
      },
    };
    const logger: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
    const got: string[] = [];
    const analyzer = createRealClipAnalyzer({
      engine,
      logger,
      onnxModels: { ids: ['blazeface-short-range'], dir: '/models' },
    });
    await analyzer.analyze({
      path: '/clips/take1.mov',
      workDir: '/home/.work',
      onWarning: (warning) => got.push(`${warning.code}: ${warning.hint ?? ''}`),
    });
    expect(got).toEqual([
      'MODEL_MISSING: Fetch the face-track and person-mask models (about 1 MB, Apache-2.0) with: REELSMITH_MODELS_DIR="/models" pnpm --filter @reelsmith/analyze models:fetch — then call analyze again.',
      'TOOL_MISSING: build it',
    ]);
  });
});
