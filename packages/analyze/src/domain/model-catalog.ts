/** A model file analyze can use. Sizes and hashes were checked on download (Dec 7, 2026). */
export interface ModelEntry {
  readonly id: string;
  readonly kind: 'whisper' | 'vad';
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
];

export function findModel(
  id: string,
  catalog: readonly ModelEntry[] = MODEL_CATALOG,
): ModelEntry | undefined {
  return catalog.find((entry) => entry.id === id);
}

/** A copy-paste command that downloads the model into `dir`. */
export function downloadCommand(entry: ModelEntry, dir: string): string {
  return `mkdir -p "${dir}" && curl -L --fail -o "${dir}/${entry.file}" ${entry.url}`;
}

export function formatMegabytes(bytes: number): string {
  return `${String(Math.round(bytes / 1_000_000))} MB`;
}
