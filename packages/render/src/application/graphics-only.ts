import { engineError, type EngineError } from '@reelsmith/schema';
import type { Size } from '../domain/geometry.js';
import type { Surface } from '../ports/surface.port.js';

interface SurfaceMakers {
  readonly createSurface: (size: Size) => Surface;
  readonly createGraphicsSurface?: (size: Size) => Surface;
}

/** A graphics-only render needs the transparent compositor; undefined when it can go ahead. */
export function graphicsOnlyBlocked(
  deps: SurfaceMakers,
  graphicsOnly: boolean | undefined,
): EngineError | undefined {
  if (graphicsOnly !== true || deps.createGraphicsSurface !== undefined) return undefined;
  return engineError('GRAPHICS_ONLY_UNAVAILABLE', 'This renderer cannot draw graphics alone.');
}

/** The transparent compositor for a graphics-only render (run() checks it exists first). */
export function surfaceFor(
  deps: SurfaceMakers,
  graphicsOnly: boolean | undefined,
  size: Size,
): Surface {
  const graphics = graphicsOnly === true ? deps.createGraphicsSurface : undefined;
  return graphics === undefined ? deps.createSurface(size) : graphics(size);
}
