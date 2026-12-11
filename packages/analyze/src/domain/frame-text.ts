import type { FrameText } from '../ports/support.port.js';

const unit = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined;

function boxOf(raw: unknown): FrameText | undefined {
  const b = (raw ?? {}) as Record<string, unknown>;
  const [x, y, width, height, confidence] = [b['x'], b['y'], b['w'], b['h'], b['confidence']].map(
    unit,
  );
  if (x === undefined || y === undefined || width === undefined || height === undefined)
    return undefined;
  const text = typeof b['text'] === 'string' ? b['text'] : '';
  return { x, y, width, height, text, confidence: confidence ?? 0 };
}

/**
 * `reelsmith-vision text` stdout (one `{"boxes":[…]}` line per frame) → boxes per frame, or
 * undefined when the line count does not match the frames sent.
 */
export function parseTextLines(stdout: string, frames: number): FrameText[][] | undefined {
  const lines = stdout.split('\n').filter((l) => l.trim() !== '');
  if (lines.length !== frames) return undefined;
  const out: FrameText[][] = [];
  for (const line of lines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return undefined;
    }
    const boxes = (parsed as { boxes?: unknown }).boxes;
    if (!Array.isArray(boxes)) return undefined;
    out.push(boxes.flatMap((b) => boxOf(b) ?? []));
  }
  return out;
}
