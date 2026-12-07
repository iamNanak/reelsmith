import type { Cloner } from '@reelsmith/clone';
import type { StyleLearner } from '../../ports/style-learner.port.js';

/**
 * StyleLearner on @reelsmith/clone (`createCloner(createNodeCloneDeps())`, built in the
 * container). clone only reads the files it is given; nothing is downloaded or uploaded.
 */
export function createRealStyleLearner(cloner: Cloner): StyleLearner {
  return {
    learn: async (req) => {
      const learned = await cloner.learnStyle({
        files: req.files,
        name: req.name,
        id: req.id,
        ...(req.signal === undefined ? {} : { signal: req.signal }),
      });
      return learned;
    },
  };
}
