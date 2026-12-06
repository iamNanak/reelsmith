/**
 * Composition root: the only place concrete adapters are created and wired
 * to ports. Tools and use cases receive their dependencies from here.
 */
export interface Container {
  readonly serverName: string;
  readonly serverVersion: string;
}

export function createContainer(): Container {
  return {
    serverName: 'reelsmith',
    serverVersion: '0.0.0',
  };
}
