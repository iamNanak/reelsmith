/** Layer boundaries from the engineering brief. */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Import cycles are not allowed.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'domain-is-pure',
      severity: 'error',
      comment:
        'Domain code imports nothing from adapters, application or ports of the same package.',
      from: { path: '^packages/[^/]+/src/domain/' },
      to: { path: '^packages/[^/]+/src/(adapters|application)/' },
    },
    {
      name: 'application-not-to-adapters',
      severity: 'error',
      comment:
        'Use cases depend on ports, not concrete adapters. Wire adapters in the composition root.',
      from: { path: '^packages/[^/]+/src/application/' },
      to: { path: '^packages/[^/]+/src/adapters/' },
    },
    {
      name: 'packages-only-through-index',
      severity: 'error',
      comment:
        'Packages import each other by package name only (their index.ts), never by deep path.',
      from: { path: '^packages/([^/]+)/' },
      to: { path: '^packages/([^/]+)/src/(?!index\\.ts$)', pathNot: '^packages/$1/' },
    },
    {
      name: 'no-node-in-domain',
      severity: 'error',
      comment: 'The domain never spawns processes or touches the file system; use a port.',
      from: { path: '^packages/[^/]+/src/domain/' },
      to: { dependencyTypes: ['core'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|node_modules)/' },
    tsConfig: { fileName: 'tsconfig.base.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['@reelsmith/source', 'import', 'types', 'default'],
    },
  },
};
