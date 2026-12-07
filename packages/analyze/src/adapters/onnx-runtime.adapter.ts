import type * as OrtModule from 'onnxruntime-node';
import type { InferenceSession, Tensor } from 'onnxruntime-node';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { FloatTensor, TensorModel, TensorModelLoader } from '../ports/tensor-model.port.js';

type Ort = typeof OrtModule;

const RUNTIME_HINT = 'Reinstall Reelsmith so its onnxruntime-node binaries match this machine.';

/**
 * Models through ONNX Runtime (onnxruntime-node, CPU provider: the MediaPipe models are tiny,
 * and CPU gives the same numbers on every OS). The runtime is imported on first use, so a
 * machine whose native binary cannot load gets TOOL_MISSING instead of a crash at start-up.
 */
export function createOnnxModelLoader(
  importRuntime: () => Promise<Ort> = () => import('onnxruntime-node'),
): TensorModelLoader {
  let runtime: Promise<Result<Ort, EngineError>> | undefined;
  const loadRuntime = () => {
    runtime ??= importRuntime().then(
      (ort) => ok(ort),
      (cause: unknown) => err(runtimeMissing(cause)),
    );
    return runtime;
  };
  return {
    async load(path) {
      const ort = await loadRuntime();
      if (!ort.ok) return ort;
      try {
        const session = await ort.value.InferenceSession.create(path, {
          executionProviders: ['cpu'],
          graphOptimizationLevel: 'all',
        });
        return ok(wrapSession(ort.value, session));
      } catch (cause) {
        return err(
          engineError('MODEL_MISSING', `${path} is not a usable ONNX model: ${message(cause)}`),
        );
      }
    },
  };
}

function wrapSession(ort: Ort, session: InferenceSession): TensorModel {
  return {
    async run(inputs) {
      const feeds: Record<string, Tensor> = {};
      for (const [name, tensor] of Object.entries(inputs)) feeds[name] = toTensor(ort, tensor);
      try {
        const outputs = await session.run(feeds);
        const out: Record<string, Float32Array> = {};
        for (const [name, value] of Object.entries(outputs)) {
          if (value.data instanceof Float32Array) out[name] = value.data;
        }
        return ok(out);
      } catch (cause) {
        return err(engineError('MODEL_FAILED', `ONNX Runtime failed: ${message(cause)}`));
      }
    },
    release: () => session.release(),
  };
}

function toTensor(ort: Ort, tensor: FloatTensor): Tensor {
  return new ort.Tensor('float32', tensor.data, [...tensor.dims]);
}

function runtimeMissing(cause: unknown): EngineError {
  return engineError(
    'TOOL_MISSING',
    `ONNX Runtime could not be loaded: ${message(cause)}`,
    RUNTIME_HINT,
  );
}

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
