# Architecture decisions

Each record in this folder holds one decision about the Wica applications, which are the deployments of Wica, the mobile application, the desktop application and the command line. The agent harness they build on lives in its own repository, WIC Agent SDK, whose design is in that repository's `specs/architecture.md`.

When a decision changes, a new record replaces it, and the old record is marked as replaced instead of being edited.

## A record's status says how far the code follows it

The status line of a record says how far the code follows its decision. It holds one of these values:

- **Not yet followed**: the decision is taken, but the code does not follow it yet.
- **Followed**: the code does what the decision says.
- **Enforced**: a check of `bun run ready`, such as a test or a dependency rule, fails when the code stops following the decision. The status says what the check holds, in words, and names no file: where a rule holds, the code cites the record's number, so searching for `ADR NNNN` finds it.
- **Superseded**: a later record replaces the decision, and the status names that record. When a later record replaces only a section, the status keeps its value and names the replaced section with the record that replaces it.

The records before 0033 still say "accepted" until each one is checked against the code.

## A record states rules and their reasons, not the implementation

A record says what must hold from now on, for whom, and why. Its Context holds the state of the world the decision answers, such as a limit of a platform or the services in use. Its Decision names no file, no package, no version, no vendor and no address, except where the name is the decision itself, as the name Wica. The values a rule needs live in the code, and the code cites the record's number where the rule holds. A rule must be one that a failure could contradict.

The records up to 0044 were written in the other style, naming the checks that hold them. Their decisions stay as they were, and only their statuses were rewritten to say what those checks hold.

A new record starts from [template.md](template.md), whose sections show what each part holds.

| Record                                                                          | Decision                                                                                                                                                   |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [0001](0001-agent-sdk-in-its-own-repository.md)                                 | The agent harness lives in its own repository                                                                                                              |
| [0002](0002-wica-is-the-only-host.md)                                           | Wica is the only host, and other machines are clients and hands                                                                                            |
| [0003](0003-wica-for-a-single-person.md)                                        | Wica can run for a single person                                                                                                                           |
| [0004](0004-ownership-and-visibility.md)                                        | Every resource has an owner and a visibility; replaced by 0040                                                                                             |
| [0005](0005-hierarchical-quotas.md)                                             | Usage quotas are hierarchical caps                                                                                                                         |
| [0006](0006-environments-are-wica-managed-mcp.md)                               | Environments are MCP servers Wica manages                                                                                                                  |
| [0007](0007-agents-timers-notifications.md)                                     | Agents, timers and notifications belong to Wica                                                                                                            |
| [0008](0008-wica-api-and-client.md)                                             | Wica has one public API and one published client                                                                                                           |
| [0009](0009-storage-parity.md)                                                  | Postgres and SQLite storage are kept equal by tests                                                                                                        |
| [0010](0010-modules-ports-adapters.md)                                          | Wica is made of modules with ports and adapters; which code imports adapters is replaced by 0032                                                           |
| [0011](0011-log-based-sync.md)                                                  | Wica syncs clients from numbered logs it owns                                                                                                              |
| [0012](0012-environment-machines.md)                                            | A machine pairs with a server, proves itself with a key and decides what it runs                                                                           |
| [0013](0013-secrets.md)                                                         | Wica uses secrets without showing them                                                                                                                     |
| [0014](0014-agents-only.md)                                                     | Wica shows agents, not conversations; its section on loose threads is replaced by 0023                                                                     |
| [0015](0015-official-instance.md)                                               | Contributing to the commons exists only on the official instance                                                                                           |
| [0016](0016-authentication.md)                                                  | Authentication is a module of adapters, and Wica is its clients' OAuth server; its guests are replaced by 0023 and 0040                                    |
| [0017](0017-protocols-at-the-edge.md)                                           | Editors reach agents through ACP in the command line, and other tools through the Wica MCP                                                                 |
| [0018](0018-packages-and-thin-applications.md)                                  | Everything is a package, and applications only compose packages                                                                                            |
| [0019](0019-tooling-like-the-sdk.md)                                            | Wica uses the same tools as the SDK: Bun, oxlint and oxfmt                                                                                                 |
| [0020](0020-authorization-with-fixed-roles.md)                                  | One authorization port decides every action, with fixed roles; replaced by 0040, which keeps the roles                                                     |
| [0021](0021-email-port.md)                                                      | Email is sent through a port                                                                                                                               |
| [0022](0022-bring-your-own-model-access.md)                                     | Each person, organization and instance brings its own model access                                                                                         |
| [0023](0023-conversations-with-or-without-agent.md)                             | A conversation has an agent or none; its section on branches is replaced by 0033                                                                           |
| [0024](0024-connector-catalog-and-accounts.md)                                  | Known Connectors come from a catalog in the code, and each holds several accounts                                                                          |
| [0025](0025-one-name-wica.md)                                                   | Wica is the only name, and the word hub is gone                                                                                                            |
| [0026](0026-interface-structure.md)                                             | The interface speaks to the person, groups settings by who acts, has one composer                                                                          |
| [0027](0027-trash-and-account-deletion.md)                                      | Deleted conversations and agents wait 30 days in a trash, and a person can delete their account                                                            |
| [0028](0028-settings-without-secrets-section.md)                                | Settings hold secrets inside Models and Connectors, and count usage limits in US dollars                                                                   |
| [0029](0029-guest-chat-on-other-sites.md)                                       | Other sites can hold a guest chat, and guests are forgotten after 30 idle days; replaced by 0040                                                           |
| [0030](0030-administration-and-directory-roles.md)                              | A company's directory gives roles in organizations; its administrators from the configuration are replaced by 0040                                         |
| [0031](0031-cloudflare-adapters-tested-in-miniflare.md)                         | The Cloudflare adapters pass their conformance suites in Miniflare before Wica deploys there                                                               |
| [0032](0032-every-service-behind-a-port.md)                                     | Everything outside the agent's logic sits behind a port, and the platform folder assembles the adapters                                                    |
| [0033](0033-cache-kept-unless-the-person-rewrites.md)                           | Wica keeps what the model already received, unless the person rewrites the conversation in place                                                           |
| [0034](0034-agent-names-unique-per-owner.md)                                    | Two agents of the same owner never share a name                                                                                                            |
| [0035](0035-wica-writes-instructions-and-tools.md)                              | Wica writes the instructions and tools of an agent, and the person shapes it by talking to it                                                              |
| [0036](0036-administrators-decide-who-creates-an-account.md)                    | The administrators decide who creates an account; its first administrator is replaced by 0040                                                              |
| [0037](0037-one-version-for-all-of-wica.md)                                     | Wica has one version, and every application it ships carries it                                                                                            |
| [0038](0038-command-line-signs-in-by-pasting-a-code.md)                         | The command line signs in without a browser on its computer by pasting back a code that a page of Wica shows                                               |
| [0039](0039-keys-in-files-when-the-keychain-does-not-answer.md)                 | When the system keychain does not answer, the command line and the local server keep their keys in files only the person can read                          |
| [0040](0040-one-authorization-system-for-every-resource-and-every-principal.md) | One authorization system decides for every resource and every principal, and a setup token names the first administrator                                   |
| [0041](0041-interface-addresses-and-router.md)                                  | The interface's pages are files that Expo Router matches, and a room's address starts with its owner                                                       |
| [0042](0042-official-instance-site-interface-and-server.md)                     | On the official instance, wica.app serves Wica's site, the interface lives under /space, and the server lives at api.wica.app                              |
| [0043](0043-every-adapter-is-first-class.md)                                    | Every adapter in this repository is first class, whether or not the official instance uses it                                                              |
| [0044](0044-apps-and-packaging.md)                                              | apps/ keeps only the applications, and packaging/ holds everything that describes a deployment                                                             |
| [0045](0045-subscription-sign-in-only-where-the-provider-allows-it.md)          | Wica offers a subscription sign-in only where the provider's terms allow a third-party application, and no longer signs in to Anthropic subscriptions      |
| [0046](0046-machine-link-binary-versioned-protocol.md)                          | The link between Wica and a machine speaks a binary protocol whose version is agreed when the connection opens                                             |
| [0047](0047-machines-forward-http-requests.md)                                  | A machine forwards HTTP requests for Wica, to the destinations its person allows                                                                           |
| [0048](0048-machine-asks-about-what-its-settings-do-not-decide.md)              | A machine asks its person about a request that its settings neither allow nor deny                                                                         |
| [0049](0049-model-servers-reached-directly-or-through-a-machine.md)             | A person, an organization or the instance adds a model server, which Wica reaches directly or through a machine                                            |
| [0050](0050-models-through-the-sdk-multi-provider-adapter.md)                   | Wica reaches models through the SDK's multi-provider adapter, signs people in itself, and offers each provider's ways in the order people prefer           |
| [0051](0051-a-secret-goes-through-a-machine-only-for-someone-who-may-use-it.md) | A secret goes through a machine only in a request to a destination the machine allows, and only through a machine whose person may already use that secret |
| [0052](0052-a-machine-has-few-actions-and-every-use-composes-them.md)           | A machine offers four actions, each run and checked in one place, and every use of Wica composes them                                                      |
| [0053](0053-a-machine-passes-on-the-tools-a-program-lends-it.md)                | A machine passes on the tools that a program running on it lends it, for the programs its person allows                                                    |
