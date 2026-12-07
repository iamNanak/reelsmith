import type { EngineError, Result } from '@reelsmith/schema';

/** A float32 tensor: flat data plus its shape. */
export interface FloatTensor {
  readonly data: Float32Array;
  readonly dims: readonly number[];
}

/** A loaded neural network (ONNX Runtime in production), run one frame at a time. */
export interface TensorModel {
  /** Runs the model on named inputs and returns every output by name. */
  run(
    inputs: Readonly<Record<string, FloatTensor>>,
  ): Promise<Result<Record<string, Float32Array>, EngineError>>;
  release(): Promise<void>;
}

/** Loads a model file. TOOL_MISSING when the runtime itself cannot be loaded on this machine. */
export interface TensorModelLoader {
  load(path: string): Promise<Result<TensorModel, EngineError>>;
}
