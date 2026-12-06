export interface Clock {
  /** Milliseconds since the epoch. */
  now(): number;
  /** ISO 8601 timestamp of now. */
  isoNow(): string;
  /** Resolves after `ms`, or early (without throwing) when `signal` aborts. */
  delay(ms: number, signal?: AbortSignal): Promise<void>;
}
