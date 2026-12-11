import { writeFcpxml } from './fcpxml.js';
import { projectLayout, type ProjectRequest } from './project-layout.js';
import { writeXmeml } from './xmeml.js';

/** The two editor timelines for one reel: FCPXML 1.10 and Premiere's xmeml 4. */
export interface ProjectFiles {
  readonly fcpxml: string;
  readonly xmeml: string;
}

/** Lays the reel's cut out once and writes it in both formats. Pure text. */
export function projectFiles(req: ProjectRequest): ProjectFiles {
  const layout = projectLayout(req);
  return { fcpxml: writeFcpxml(layout), xmeml: writeXmeml(layout) };
}
