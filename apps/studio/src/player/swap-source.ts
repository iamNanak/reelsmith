// Changes what the player plays without losing the place in the edit. Raw plays source time;
// Final and Draft play output time, so the playhead is read in SOURCE time before the swap and
// sought back through the new source's segments once its metadata is in. Used by player-sync
// and by the draft controller.
import type { Player, PlayerSource } from './player.js';

/** Drops the previous swap's pending seek (a newer source replaced it, or it failed). */
const pending = new WeakMap<Player, () => void>();

function cancelPending(player: Player): void {
  pending.get(player)?.();
  pending.delete(player);
}

/**
 * Sets `source` at the same moment of the edit. Plays once loaded, after the seek, when
 * `autoplay` is set or the video was playing.
 */
export function swapSource(player: Player, source: PlayerSource | undefined, autoplay = false) {
  const { video } = player;
  const ms = player.sourceMs();
  const play = autoplay || !video.paused;
  cancelPending(player);
  player.setSource(source, false);
  if (source === undefined || (!(ms > 0) && !play)) return;
  const loaded = (): void => {
    cancelPending(player);
    if (ms > 0) player.seekSource(ms);
    if (play) void video.play().catch(() => undefined);
  };
  const failed = (): void => {
    cancelPending(player);
  };
  video.addEventListener('loadedmetadata', loaded);
  video.addEventListener('error', failed);
  pending.set(player, () => {
    video.removeEventListener('loadedmetadata', loaded);
    video.removeEventListener('error', failed);
  });
}
