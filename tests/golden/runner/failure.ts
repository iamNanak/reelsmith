// Turning a failed clip run into a message a person can act on.

/** Adds the fix for the two set-up problems a golden run on a new Mac usually hits. */
export function explainFailure(message: string): string {
  if (message.includes('MODEL_MISSING'))
    return `MODEL_MISSING: the whisper model is not installed; set REELSMITH_MODELS_DIR. ${message}`;
  if (message.includes('person-mask helper'))
    return `masks-unavailable: build native/vision/scripts/build-release.sh or set REELSMITH_VISION_BIN. ${message}`;
  return message;
}

/** Rejects when `work` takes longer than `ms`, so one stuck server cannot stop the whole run. */
export function withTimeout<T>(work: Promise<T>, limit: { ms: number; label: string }): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${limit.label} timed out after ${String(Math.round(limit.ms / 1000))} s`));
    }, limit.ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}
