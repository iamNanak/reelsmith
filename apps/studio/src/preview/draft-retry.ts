// The Retry that goes with a failed draft (raw clip + error + Retry), and the automatic retry
// when the assets change while it is failed (the viewer installed the missing music track).
import type { Player } from '../player/player.js';
import { follow, type Store, type StudioState } from '../store.js';

const failed = (s: StudioState) => s.previewMode === 'draft' && s.draft.status === 'failed';

export function followRetry(req: {
  store: Store;
  player: Player;
  retry: () => void;
  /** False when retrying cannot help (no render_draft, no MSE). */
  canRetry: () => boolean;
}): (() => void)[] {
  const { store, player } = req;
  const action = {
    label: 'Retry',
    run: () => {
      req.retry();
    },
  };
  const badge = (): void => {
    player.setBadgeAction(failed(store.get()) && req.canRetry() ? action : undefined);
  };
  return [
    follow(store, (s) => [failed(s), s.draft.error], badge),
    follow(
      store,
      (s) => [s.assets],
      () => {
        if (failed(store.get()) && req.canRetry()) req.retry();
      },
    ),
  ];
}
