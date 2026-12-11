// Drafted windows kept in memory: least recently used first out, and older plans before newer.

export interface CachedDraft {
  readonly key: string;
  readonly planId: string;
  /** Where the window starts in the reel, in seconds: firstFrame / fps from the reply. */
  readonly startSec: number;
  readonly bytes: ArrayBuffer;
}

export const DRAFT_CACHE_BYTES = 96 * 1024 ** 2;
const KEEP_PLANS = 3;

export interface DraftCache {
  get(key: string): CachedDraft | undefined;
  put(entry: CachedDraft): void;
  readonly bytes: number;
}

/** Where a drafted window sits on the reel's clock. The engine's first frame can differ from startMs by a frame. */
export function windowStartSec(reply: { firstFrame: number; fps: number }): number {
  return reply.firstFrame / reply.fps;
}

class LruDraftCache implements DraftCache {
  // Map order is use order: the first entry is the least recently used.
  private readonly entries = new Map<string, CachedDraft>();
  private total = 0;
  private plans: string[] = []; // newest first, by the last put

  constructor(
    private readonly maxBytes: number,
    private readonly keepPlans: number,
  ) {}

  get bytes(): number {
    return this.total;
  }

  get(key: string): CachedDraft | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  put(entry: CachedDraft): void {
    this.drop(entry.key);
    this.entries.set(entry.key, entry);
    this.total += entry.bytes.byteLength;
    this.plans = [entry.planId, ...this.plans.filter((p) => p !== entry.planId)];
    while (this.total > this.maxBytes) {
      const key = this.victim();
      if (key === undefined) return;
      this.drop(key);
    }
  }

  private drop(key: string): void {
    const entry = this.entries.get(key);
    if (entry === undefined) return;
    this.entries.delete(key);
    this.total -= entry.bytes.byteLength;
  }

  /** The least recently used entry of a plan past the last few, else the least recently used. */
  private victim(): string | undefined {
    const old = new Set(this.plans.slice(this.keepPlans));
    for (const [key, entry] of this.entries) if (old.has(entry.planId)) return key;
    return this.entries.keys().next().value;
  }
}

export function createDraftCache(opts?: { maxBytes?: number; keepPlans?: number }): DraftCache {
  return new LruDraftCache(opts?.maxBytes ?? DRAFT_CACHE_BYTES, opts?.keepPlans ?? KEEP_PLANS);
}
