// Module rules of ADR 0010. A workspace import resolves either to the package folder or, through
// the isolated linker, to its link under node_modules; both forms are checked.
const wicaSrc = '(^packages/wica/|node_modules/@workers-intelligence-commons/wica/)src/'
// The composition roots, which choose the adapters, and the conformance suites, which run them.
const adapterUsers = [
  '^apps/(server|cli)/',
  `${wicaSrc}platform/`,
  `${wicaSrc}[^/]+/conformance[.]ts$`,
]

module.exports = {
  forbidden: [
    {
      name: 'wica-module-through-port',
      comment: 'A module of Wica reaches another module only through its port.ts.',
      severity: 'error',
      from: { path: `${wicaSrc}([^/]+)/`, pathNot: `${wicaSrc}platform/` },
      to: {
        path: `${wicaSrc}[^/]+/`,
        pathNot: [`${wicaSrc}$2/`, `${wicaSrc}[^/]+/port[.]ts$`],
      },
    },
    {
      name: 'wica-adapters-in-composition-roots',
      comment:
        'Only composition roots and conformance suites import adapters; inside an adapters folder, files import each other.',
      severity: 'error',
      from: { pathNot: [...adapterUsers, `${wicaSrc}[^/]+/adapters/`] },
      to: { path: `${wicaSrc}[^/]+/adapters/` },
    },
    {
      name: 'packages-without-apps',
      comment: 'Applications compose packages, never the reverse.',
      severity: 'error',
      from: { path: '^packages/' },
      to: {
        path: '^apps/|node_modules/@workers-intelligence-commons/wica-(web|cli|server)/',
      },
    },
    {
      name: 'web-standard-packages',
      comment:
        'Wica runs on Cloudflare Workers, and the client and its hooks in browsers and React Native.',
      severity: 'error',
      from: {
        path: '^packages/(wica|wica-client|wica-react)/src/',
        pathNot: '(^|/)conformance[.]ts$',
      },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'machine-protocol-web-standard',
      comment:
        'Wica runs the machine protocol and suites on Cloudflare Workers; what needs Node goes in a node.ts.',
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
    // Tests are left out of the graph, and so are the folders the site's build generates.
    exclude: { path: '(^|/)test/|^apps/site/(dist|[.]astro)/' },
  },
}
