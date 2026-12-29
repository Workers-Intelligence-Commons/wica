// Rules of the modules (ADR 0010) and of the packages (ADR 0079). A workspace import resolves either to the package folder or, through
// the isolated linker, to its link under node_modules; both forms are checked.
const inPackage = (name) =>
  `(^packages/${name}/|node_modules/@workers-intelligence-commons/wica-${name}/)`
const coreSrc = `${inPackage('core')}src/`
// The composition roots, which choose the adapters, and the conformance suites, which run them.
const adapterUsers = [
  '^apps/(server|desktop)/',
  `${coreSrc}platform/`,
  `${coreSrc}[^/]+/conformance[.]ts$`,
]

/** The tables of each module, one file per database. */
const tables = `${coreSrc}[^/]+/adapters/(sqlite|postgres)/schema[.]ts$`

const machineKeys = '^packages/machine/src/keys/'
/** What the programs that run a machine share; they do not act for an agent. */
const machinePrograms = '^packages/machine/src/programs/'

module.exports = {
  forbidden: [
    {
      name: 'wica-module-through-port',
      comment:
        'A module of Wica reaches another module only through its port.ts. Its tables, which the next rule holds, also name those of others.',
      severity: 'error',
      from: {
        path: `${coreSrc}([^/]+)/`,
        pathNot: [`${coreSrc}platform/`, tables],
      },
      to: {
        path: `${coreSrc}[^/]+/`,
        pathNot: [
          `${coreSrc}$2/`,
          `${coreSrc}[^/]+/port[.]ts$`,
          // The protocol of the machines is a contract as a whole, which these two files hold.
          `${coreSrc}protocol/(suites/)?index[.]ts$`,
        ],
      },
    },
    {
      name: 'wica-tables-name-tables',
      comment:
        'ADR 0082: a foreign key is written between two tables, so the tables of a module may name those of another in the same database, and nothing else of it but its port.',
      severity: 'error',
      from: { path: `${coreSrc}([^/]+)/adapters/(sqlite|postgres)/schema[.]ts$` },
      to: {
        path: `${coreSrc}[^/]+/`,
        pathNot: [
          `${coreSrc}$2/`,
          `${coreSrc}[^/]+/port[.]ts$`,
          `${coreSrc}[^/]+/adapters/$3/schema[.]ts$`,
        ],
      },
    },
    {
      name: 'wica-adapters-in-composition-roots',
      comment:
        'Only composition roots and conformance suites import adapters; inside an adapters folder, files import each other.',
      severity: 'error',
      from: { pathNot: [...adapterUsers, `${coreSrc}[^/]+/adapters/`] },
      to: { path: `${coreSrc}[^/]+/adapters/` },
    },
    {
      name: 'wica-entries-add-no-rule',
      comment:
        'ADR 0056: a route of the API and the Wica MCP reach a service and decide nothing, so they import no module that stores or limits something. Signing in, pairing a machine and an agent woken from outside are no such route.',
      severity: 'error',
      from: {
        path: [
          `${coreSrc}(account|admin|api|connectors|models|settings|skills|wica-mcp)/(routes|server)[.]ts$`,
          `${coreSrc}services/(http|tools)[.]ts$`,
        ],
      },
      to: {
        path: [
          `${coreSrc}(orgs|quotas|secrets|consent|machines|skills|connectors|account)/`,
          `${coreSrc}authz/(?!port)`,
        ],
        pathNot: `${coreSrc}account/services[.]ts$`,
      },
    },
    {
      name: 'models-called-by-the-meter',
      comment:
        'ADR 0088: spending/calls.ts makes the model of a call, from the line the meter opened for it, and platform/search.ts the search by meaning, counted. models/catalog.ts gives the rest of the adapter of providers, which calls no model.',
      severity: 'error',
      from: {
        path: '^(packages|apps)/',
        pathNot: [`${coreSrc}spending/calls[.]ts$`, `${coreSrc}models/catalog[.]ts$`],
      },
      to: {
        path: '(^vendor/wic-agent-sdk/packages|node_modules/@workers-intelligence-commons)/multi-provider/',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'search-counted-where-it-is-made',
      comment:
        'ADR 0088: platform/search.ts alone calls what gives texts their vectors, and counts it.',
      severity: 'error',
      from: {
        pathNot: [
          `${coreSrc}platform/search[.]ts$`,
          `${coreSrc}agents/adapters/openai-embeddings/`,
          `${coreSrc}agents/conformance[.]ts$`,
        ],
      },
      to: { path: `${coreSrc}agents/adapters/openai-embeddings/` },
    },
    {
      name: 'lines-opened-by-the-meter',
      comment:
        'ADR 0088: only the meter opens the line a call goes through, once the row of the call is written.',
      severity: 'error',
      from: { pathNot: `${coreSrc}spending/(meter|line)[.]ts$` },
      to: { path: `${coreSrc}spending/line[.]ts$`, dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'signing-in-stays-in-adapters',
      comment:
        'ADR 0010, 0080, 0081: the libraries that check what an identity or model provider signed are the choice of an adapter, so nothing else of the core imports them.',
      severity: 'error',
      from: { path: coreSrc, pathNot: `${coreSrc}[^/]+/adapters/` },
      to: { path: 'node_modules/(jose|@simplewebauthn/server)/' },
    },
    {
      name: 'packages-without-apps',
      comment: 'Applications compose packages, never the reverse.',
      severity: 'error',
      from: { path: '^packages/' },
      to: {
        path: '^apps/|node_modules/@workers-intelligence-commons/wica-(web|cli|desktop|server)/',
      },
    },
    {
      name: 'core-without-machine',
      comment:
        'ADR 0079: a machine depends on the core, never the reverse, so what runs on a computer stays out of a server and of a browser.',
      severity: 'error',
      from: { path: '^packages/(core|client|react|crab)/|^apps/(server|web)/src/' },
      to: { path: inPackage('machine') },
    },
    {
      name: 'machine-takes-only-the-protocol',
      comment: 'ADR 0079: a machine takes nothing of the core but the protocol it speaks.',
      severity: 'error',
      from: { path: '^packages/machine/' },
      to: { path: inPackage('core'), pathNot: `${coreSrc}protocol/` },
    },
    {
      name: 'protocol-stands-alone',
      comment:
        'ADR 0079: the protocol reaches nothing else of Wica, so a program that speaks it does not carry the rest of the core.',
      severity: 'error',
      from: { path: `${coreSrc}protocol/` },
      to: {
        path: '^(packages|vendor)/|node_modules/@workers-intelligence-commons/',
        pathNot: `${coreSrc}(protocol/|result[.]ts$)`,
      },
    },
    {
      name: 'browser-without-server',
      comment: 'ADR 0079: nothing of the server reaches the browser.',
      severity: 'error',
      from: { path: '^packages/(client|react|crab)/|^apps/web/src/' },
      to: { path: inPackage('core') },
    },
    {
      name: 'machine-without-its-programs',
      comment:
        'ADR 0090: what the programs of a computer share is built on the machine, which knows nothing of them.',
      severity: 'error',
      from: { path: '^packages/machine/src/', pathNot: machinePrograms },
      to: { path: machinePrograms },
    },
    {
      name: 'program-folders-apart',
      comment:
        'ADR 0090: each of these folders takes nothing of the programs but the JSON files, so that it can be used alone.',
      severity: 'error',
      from: { path: `${machinePrograms}(acp|oauth-client|json-files)/` },
      to: {
        path: machinePrograms,
        pathNot: [`${machinePrograms}$1/`, `${machinePrograms}json-files/index[.]ts$`],
      },
    },
    {
      name: 'program-folders-through-index',
      comment: 'ADR 0090: these folders are reached through their index.ts.',
      severity: 'error',
      from: {
        path: machinePrograms,
        pathNot: `${machinePrograms}(acp|oauth-client|json-files)/`,
      },
      to: {
        path: `${machinePrograms}(acp|oauth-client|json-files)/`,
        pathNot: `${machinePrograms}[^/]+/index[.]ts$`,
      },
    },
    {
      name: 'cli-holds-no-wica',
      comment:
        'ADR 0093: the command line joins a computer to a Wica and holds none, so it takes nothing of the core but the protocol, and nothing that serves or stores.',
      severity: 'error',
      from: { path: '^apps/cli/src/' },
      to: {
        path: [inPackage('core'), 'node_modules/(hono|@hono/[^/]+|drizzle-orm|quickjs-wasi)/'],
        pathNot: `${coreSrc}protocol/`,
      },
    },
    {
      name: 'programs-apart',
      comment:
        'ADR 0090: the application and the command line share code through a package, never through each other.',
      severity: 'error',
      from: { path: '^apps/(desktop|cli)/' },
      to: {
        path: '^apps/(desktop|cli)/|node_modules/@workers-intelligence-commons/wica-(desktop|cli)/',
        pathNot: '^apps/$1/',
      },
    },
    {
      name: 'desktop-pages-without-node',
      comment:
        'ADR 0092: a page of the application reaches this computer only through what the bridge lists.',
      severity: 'error',
      from: { path: '^apps/desktop/src/(pages/|bridge[.]ts)' },
      to: {
        dependencyTypesNot: ['type-only'],
        path: '^apps/desktop/src/(main|engine|command|preload)/|node_modules/electron/',
      },
    },
    {
      name: 'desktop-pages-without-node-modules',
      comment: 'ADR 0092: no module of Node either.',
      severity: 'error',
      from: { path: '^apps/desktop/src/(pages/|preload/|bridge[.]ts)' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'web-standard-packages',
      comment:
        'Wica and the protocol of its machines run on Cloudflare Workers, and the client and its hooks in browsers and React Native. What needs Node goes in a node.ts or a node folder.',
      severity: 'error',
      from: {
        path: '^packages/(core|client|react)/src/',
        pathNot: '(^|/)(node[.]ts|node/.*|conformance[.]ts)$',
      },
      to: { dependencyTypes: ['core'] },
    },
    // ADR 0052: each action of a machine is carried out, and checked against the machine's
    // settings, in one file. Only that file spawns processes, touches the file system for an
    // agent, or opens network connections; the other files allowed below do so for the machine
    // itself, never for a request of Wica.
    {
      name: 'machine-processes-in-their-action',
      comment:
        'ADR 0052: only the commands action spawns processes, besides the keychain adapter, which runs the system keychain to keep the machine key, what opens the browser of the person, and what uses the computer, which turns on and off how it sees windows.',
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: [
          '^packages/machine/src/tools/processes[.]ts$',
          `${machineKeys}adapters/keychain[.]ts$`,
          `${machinePrograms}browser[.]ts$`,
          '^packages/machine/src/tools/computer[.]ts$',
        ],
      },
      to: { dependencyTypes: ['core'], path: '^(child_process|cluster|worker_threads)$' },
    },
    {
      name: 'machine-local-servers-in-their-action',
      comment:
        'ADR 0052: only the Local servers action and the use of the computer start an MCP server as a process.',
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: '^packages/machine/src/tools/(local-servers|computer)[.]ts$',
      },
      to: { path: '@modelcontextprotocol/client/.*stdio' },
    },
    {
      name: 'machine-files-in-their-action',
      comment:
        "ADR 0052: only the files action touches the file system for an agent. The machine's own files are allowed: its settings and state, its key file, the socket where programs lend tools and the check of which programs it can describe.",
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: [
          '^packages/machine/src/tools/files[.]ts$',
          '^packages/machine/src/config/(settings|state)[.]ts$',
          `${machineKeys}adapters/file[.]ts$`,
          '^packages/machine/src/attach/socket[.]ts$',
          '^packages/machine/src/tools/description[.]ts$',
          '^packages/machine/src/tools/computer[.]ts$',
          machinePrograms,
        ],
      },
      to: { dependencyTypes: ['core'], path: '^fs(/promises)?$' },
    },
    {
      name: 'machine-network-in-their-action',
      comment:
        'ADR 0052: only the forwarding action reaches the network for Wica. Also allowed: the local socket of the programs that lend tools (ADR 0053), and the local callback of pairing (ADR 0012).',
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: [
          '^packages/machine/src/tools/forward[.]ts$',
          '^packages/machine/src/attach/socket[.]ts$',
          '^packages/machine/src/pairing/pairing[.]ts$',
          `${machinePrograms}(oauth-client|acp)/`,
        ],
      },
      to: {
        dependencyTypes: ['core'],
        path: '^(net|http|https|http2|tls|dgram|dns(/promises)?)$',
      },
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
    // Tests are left out of the graph, and so is what the builds write, which is no source.
    exclude: {
      path: '(^|/)test/|^apps/[^/]+/(dist[^/]*|[.]astro|[.]expo)/|^packaging/(binaries|cloudflare/pages)/',
    },
  },
}
