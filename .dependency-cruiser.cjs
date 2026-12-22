// Module rules of ADR 0010. A workspace import resolves either to the package folder or, through
// the isolated linker, to its link under node_modules; both forms are checked.
const wicaSrc = '(^packages/wica/|node_modules/@workers-intelligence-commons/wica/)src/'
// The composition roots, which choose the adapters, and the conformance suites, which run them.
const adapterUsers = [
  '^apps/(server|cli)/',
  `${wicaSrc}platform/`,
  `${wicaSrc}[^/]+/conformance[.]ts$`,
]

const machineKeys = '^packages/machine/src/keys/'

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
      name: 'wica-entries-add-no-rule',
      comment:
        'ADR 0056: a route of the API and the Wica MCP reach a service and decide nothing, so they import no module that stores or limits something. Signing in, pairing a machine and an agent woken from outside are no such route.',
      severity: 'error',
      from: {
        path: [
          `${wicaSrc}(account|admin|api|connectors|models|skills|wica-mcp)/(routes|server)[.]ts$`,
          `${wicaSrc}services/(http|tools)[.]ts$`,
        ],
      },
      to: {
        path: [
          `${wicaSrc}(orgs|quotas|secrets|consent|machines|skills|connectors|account)/`,
          `${wicaSrc}authz/(?!port)`,
        ],
        pathNot: `${wicaSrc}account/services[.]ts$`,
      },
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
    // ADR 0052: each action of a machine is carried out, and checked against the machine's
    // settings, in one file. Only that file spawns processes, touches the file system for an
    // agent, or opens network connections; the other files allowed below do so for the machine
    // itself, never for a request of Wica.
    {
      name: 'machine-processes-in-their-action',
      comment:
        'ADR 0052: only the commands action spawns processes, besides the keychain adapter, which runs the system keychain to keep the machine key.',
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: [
          '^packages/machine/src/tools/processes[.]ts$',
          `${machineKeys}adapters/keychain[.]ts$`,
        ],
      },
      to: { dependencyTypes: ['core'], path: '^(child_process|cluster|worker_threads)$' },
    },
    {
      name: 'machine-local-servers-in-their-action',
      comment: 'ADR 0052: only the Local servers action starts an MCP server as a process.',
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: '^packages/machine/src/tools/local-servers[.]ts$',
      },
      to: { path: '@modelcontextprotocol/client/.*stdio' },
    },
    {
      name: 'machine-files-in-their-action',
      comment:
        "ADR 0052: only the files action touches the file system for an agent. The machine's own files are allowed: its settings and state, its key file, the socket where programs lend tools, the check of which programs it can describe, and what the closed space of the commands holds (ADR 0056), which is decided from what the computer has.",
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: [
          '^packages/machine/src/tools/files[.]ts$',
          '^packages/machine/src/config/(settings|state)[.]ts$',
          `${machineKeys}adapters/file[.]ts$`,
          '^packages/machine/src/attach/socket[.]ts$',
          '^packages/machine/src/tools/description[.]ts$',
          '^packages/machine/src/tools/closed-space[.]ts$',
        ],
      },
      to: { dependencyTypes: ['core'], path: '^fs(/promises)?$' },
    },
    {
      name: 'machine-network-in-their-action',
      comment:
        'ADR 0052: only the forwarding action reaches the network for Wica. Also allowed: the local socket of the programs that lend tools (ADR 0053), the local callback of pairing (ADR 0012), and the question to the display of this computer whether any program may type in its windows (ADR 0056).',
      severity: 'error',
      from: {
        path: '^packages/machine/src/',
        pathNot: [
          '^packages/machine/src/tools/forward[.]ts$',
          '^packages/machine/src/attach/socket[.]ts$',
          '^packages/machine/src/pairing/pairing[.]ts$',
          '^packages/machine/src/tools/closed-space[.]ts$',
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
    // Tests are left out of the graph, and so are the folders the site's build generates.
    exclude: { path: '(^|/)test/|^apps/site/(dist|[.]astro)/' },
  },
}
