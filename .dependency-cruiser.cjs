// Module rules of ADR 0010. A workspace import resolves either to the package folder or, through
// the isolated linker, to its link under node_modules; both forms are checked.
const hubSrc = '(^packages/hub/|node_modules/@workers-intelligence-commons/wica-hub/)src/'
// The composition roots, which choose the adapters, and the conformance suites, which run them.
const adapterUsers = [
  '^apps/(cloudflare|compose|cli)/',
  `${hubSrc}platform/`,
  `${hubSrc}[^/]+/conformance[.]ts$`,
]

module.exports = {
  forbidden: [
    {
      name: 'hub-module-through-port',
      comment: 'A module of the hub reaches another module only through its port.ts.',
      severity: 'error',
      from: { path: `${hubSrc}([^/]+)/`, pathNot: `${hubSrc}platform/` },
      to: {
        path: `${hubSrc}[^/]+/`,
        pathNot: [`${hubSrc}$2/`, `${hubSrc}[^/]+/port[.]ts$`],
      },
    },
    {
      name: 'hub-adapters-in-composition-roots',
      comment:
        'Only composition roots and conformance suites import adapters; inside an adapters folder, files import each other.',
      severity: 'error',
      from: { pathNot: [...adapterUsers, `${hubSrc}[^/]+/adapters/`] },
      to: { path: `${hubSrc}[^/]+/adapters/` },
    },
    {
      name: 'packages-without-apps',
      comment: 'Applications compose packages, never the reverse.',
      severity: 'error',
      from: { path: '^packages/' },
      to: {
        path: '^apps/|node_modules/@workers-intelligence-commons/wica-(web|cli|cloudflare|compose)/',
      },
    },
    {
      name: 'web-standard-packages',
      comment:
        'The hub runs on Cloudflare Workers, and the client and its hooks in browsers and React Native.',
      severity: 'error',
      from: {
        path: '^packages/(hub|hub-client|hub-react)/src/',
        pathNot: '(^|/)conformance[.]ts$',
      },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'machine-protocol-web-standard',
      comment:
        'The hub runs the machine protocol and suites on Cloudflare Workers; what needs Node goes in a node.ts.',
      severity: 'error',
      from: {
        path: '^packages/machine/src/(protocol|suites)/',
        pathNot: '(^|/)(node|conformance)[.]ts$',
      },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'no-cycle',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'import-resolved',
      comment: 'An unresolved import would escape every rule above.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    // The workspace packages export their .ts sources; without these options their imports stay
    // unresolved and the graph rules see nothing.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'default'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs'],
    },
    // Tests are left out of the graph, and legacy folders hold sources waiting to be ported.
    exclude: { path: '(^|/)(test|legacy)/' },
  },
}
