/** A model file analyze can use. Sizes and hashes were checked on download (Dec 7, 2026). */
export interface ModelEntry {
  readonly id: string;
  readonly kind: 'whisper' | 'vad' | 'segmentation' | 'face';
  readonly file: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly url: string;
  readonly license: string;
  /** whisper-cli `--dtw` preset name for this model. */
  readonly dtwPreset?: string;
  /** True when the model only knows English. */
  readonly englishOnly?: boolean;
}

const WHISPER_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';
const VAD_BASE = 'https://huggingface.co/ggml-org/whisper-vad/resolve/main';
/** ONNX conversions of Google's MediaPipe models, pinned to a commit so the hash never drifts. */
const SELFIE_BASE =
  'https://huggingface.co/onnx-community/mediapipe_selfie_segmentation/resolve/be49485c8e027524be38591817fc5cd31bd9d00e';
const FACE_BASE =
  'https://huggingface.co/unity/inference-engine-blaze-face/resolve/6b3dcfdd87c36a157477329821bab552eddc8f79';

/** Long-range face model, pinned to a Tensor46/mpface commit so the hash never drifts. */
const MPFACE_BASE =
  'https://raw.githubusercontent.com/tensor46/mpface/1d109856c099c05794c53c51b3eec63f0caa348a';

/** Catalog ids of the ONNX models (person masks and face track on every OS). */
export const SELFIE_SEGMENTATION_MODEL = 'mediapipe-selfie-segmentation';
export const FACE_DETECTION_MODEL = 'blazeface-short-range';
/** Optional second face model for wide shots; the tracker works without it. */
export const FACE_LONG_RANGE_MODEL = 'blazeface-long-range';

/** Official ggml conversions (MIT). Hashes match the Hugging Face LFS sha256. */
export const MODEL_CATALOG: readonly ModelEntry[] = [
  {
    id: 'whisper-base.en',
    kind: 'whisper',
    file: 'ggml-base.en.bin',
    sizeBytes: 147_964_211,
    sha256: 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
    url: `${WHISPER_BASE}/ggml-base.en.bin`,
    license: 'MIT',
    dtwPreset: 'base.en',
    englishOnly: true,
  },
  {
    id: 'whisper-base',
    kind: 'whisper',
    file: 'ggml-base.bin',
    sizeBytes: 147_951_465,
    sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
    url: `${WHISPER_BASE}/ggml-base.bin`,
    license: 'MIT',
    dtwPreset: 'base',
  },
  {
    id: 'whisper-small',
    kind: 'whisper',
    file: 'ggml-small.bin',
    sizeBytes: 487_601_967,
    sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
    url: `${WHISPER_BASE}/ggml-small.bin`,
    license: 'MIT',
    dtwPreset: 'small',
  },
  {
    id: 'silero-vad-v6.2.0',
    kind: 'vad',
    file: 'ggml-silero-v6.2.0.bin',
    sizeBytes: 885_098,
    sha256: '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987',
    url: `${VAD_BASE}/ggml-silero-v6.2.0.bin`,
    license: 'MIT',
  },
  {
    id: 'silero-vad-v5.1.2',
    kind: 'vad',
    file: 'ggml-silero-v5.1.2.bin',
    sizeBytes: 885_098,
    sha256: '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf',
    url: `${VAD_BASE}/ggml-silero-v5.1.2.bin`,
    license: 'MIT',
  },
  {
    id: SELFIE_SEGMENTATION_MODEL,
    kind: 'segmentation',
    file: 'mediapipe-selfie-segmentation.onnx',
    sizeBytes: 462_352,
    sha256: '3241ac4ad8aa35bdaf33946776db29f7c283a413aa0b0dacb9483594b4531aad',
    url: `${SELFIE_BASE}/onnx/model.onnx`,
    license: 'Apache-2.0',
  },
  {
    id: FACE_DETECTION_MODEL,
    kind: 'face',
    file: 'blazeface-short-range.onnx',
    sizeBytes: 418_465,
    sha256: '587fa34c93de9a523e691669d2405671d67faad86e595e9a63c6d3db401f18f4',
    url: `${FACE_BASE}/models/blaze_face_short_range.onnx`,
    license: 'Apache-2.0',
  },
  {
    // MediaPipe's long-range BlazeFace (256x256, 896 anchors; the "back camera" model) as ONNX
    // with box decoding in the graph, from Tensor46/mpface. Model files are under MediaPipe's
    // Apache-2.0 (src/mpface/assets/README.md); the repo's own code is MIT and not used.
    id: FACE_LONG_RANGE_MODEL,
    kind: 'face',
    file: 'blazeface-long-range.onnx',
    sizeBytes: 651_010,
    sha256: 'e6e64a5399d3e841504d7fedda3af60d0e8f7299c77223c89ddd31528c389a37',
    url: `${MPFACE_BASE}/src/mpface/assets/long.onnx`,
    license: 'Apache-2.0',
  },
];

export function findModel(
  id: string,
  catalog: readonly ModelEntry[] = MODEL_CATALOG,
): ModelEntry | undefined {
  return catalog.find((entry) => entry.id === id);
}

/**
 * A copy-paste command that downloads the model into `dir`. On Windows it uses `curl.exe`
 * (built into Windows 10 and 11) with a backslash path and `--create-dirs` instead of `mkdir -p`,
 * so it works in both cmd and PowerShell.
 */
export function downloadCommand(
  entry: ModelEntry,
  dir: string,
  style: 'posix' | 'win32' = 'posix',
): string {
  if (style === 'win32') {
    const target = `${dir.replace(/[\\/]+$/, '')}\\${entry.file}`;
    return `curl.exe -L --fail --create-dirs -o "${target}" ${entry.url}`;
  }
  return `mkdir -p "${dir}" && curl -L --fail -o "${dir}/${entry.file}" ${entry.url}`;
}

export function formatMegabytes(bytes: number): string {
  return `${String(Math.round(bytes / 1_000_000))} MB`;
}
