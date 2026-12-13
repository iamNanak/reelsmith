// What the screen reader hears when a render ends: its outcome, never the last stage it was on
// (QA H3: "Rendering: Encode" stayed after a failure).

export interface RenderEnd {
  readonly status: string;
  readonly error?: string | undefined;
}

export function endStatusText(result: RenderEnd): string {
  if (result.status === 'failed') return `Render failed: ${result.error ?? 'unknown error'}`;
  if (result.status === 'cancelled') return 'Render cancelled';
  return 'Render finished';
}
