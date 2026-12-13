/** What to log for a thrown value: an Error's stack (message included), else its text. */
export function stackOf(cause: unknown): string {
  if (cause instanceof Error) return cause.stack ?? `${cause.name}: ${cause.message}`;
  return String(cause);
}
