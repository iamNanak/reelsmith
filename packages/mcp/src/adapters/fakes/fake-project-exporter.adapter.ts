import { ok } from '@reelsmith/schema';
import type {
  OverlayRequest,
  ProjectExporter,
  ProjectTimelinesRequest,
} from '../../ports/project-exporter.port.js';

/** One fixed, well-formed document per format, naming the overlay when there is one. */
function placeholder(req: ProjectTimelinesRequest) {
  const overlay = req.overlayPath === undefined ? '' : `<!-- overlay: ${req.overlayPath} -->`;
  return {
    fcpxml: `<?xml version="1.0" encoding="UTF-8"?>\n<fcpxml version="1.10">${overlay}</fcpxml>\n`,
    xmeml: `<?xml version="1.0" encoding="UTF-8"?>\n<xmeml version="4">${overlay}</xmeml>\n`,
  };
}

/**
 * Fake mode's project exporter: placeholder timelines and an overlay that is reported but never
 * written. Tests pass `overlay` to fail or slow the overlay pass.
 */
export function createFakeProjectExporter(
  overlay: (req: OverlayRequest) => ReturnType<ProjectExporter['renderOverlay']> = (req) =>
    Promise.resolve(ok({ outputPath: req.outPath })),
): ProjectExporter & { readonly overlays: OverlayRequest[] } {
  const overlays: OverlayRequest[] = [];
  return {
    overlays,
    timelines: placeholder,
    renderOverlay: (req) => {
      overlays.push(req);
      return overlay(req);
    },
  };
}
