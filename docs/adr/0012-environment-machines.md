# 0012. A machine pairs with a server, proves itself with a key and decides what it runs

Status: accepted, 2026-12-05. [ADR 0067](0067-a-command-an-agent-runs-has-the-rights-of-the-person.md) replaces the sentence that makes a sandbox an optional adapter. [ADR 0070](0070-a-computer-opens-its-shell-to-one-account.md) replaces what it says of the commands a machine allows. [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces the sentence where a setting chooses the suite of the keys.

## Context

A machine, such as a laptop, a server or the desktop application, runs tools for a server as an environment ([ADR 0006](0006-environments-are-wica-managed-mcp.md)). Because Wica asks it to run commands, the machine must join Wica safely, say what it offers, refuse what the person does not allow, and survive disconnections.

## Decision

### A machine joins a server by pairing, then proves its identity with a key

A machine joins a server by pairing. The command line opens Wica in the browser with a pairing code in the address, the person approves the pairing there, and Wica answers through a callback to a local address on the machine. A machine without a browser, such as a server, shows the code and waits while the person approves the pairing from another device.

A machine proves its identity to Wica with a key pair. The machine creates the key pair during pairing, and Wica keeps only the public key. At each connection, the machine signs a challenge from Wica. The signature is hybrid, a classical algorithm combined with a post-quantum one, so that it holds while either one stands. The connection uses a hybrid key exchange in the same way, wherever the runtime that runs the code offers one. That runtime is a JavaScript runtime, such as Node, Bun, Cloudflare Workers or a browser.

The algorithms are grouped into named suites behind a port, so that Wica can change them without a change to the code. A setting of Wica, also given by an environment variable, chooses the suite. Each key records the suite that created it. A machine moves to a new key by signing it with its current one, without pairing again. Two suites exist at first:

- the default, which signs with Ed25519 combined with ML-DSA and exchanges keys with X25519 combined with ML-KEM-1024;
- a signature suite with Ed25519 combined with SLH-DSA. The security of SLH-DSA rests on hash functions only, not on the lattice problems behind ML-KEM and ML-DSA.

### The machine keeps the person's settings apart from its own state

The machine keeps what the person writes apart from what it writes for itself, in two files that follow the XDG Base Directory specification. `settings.json` holds the machine's local policy, which the person writes. It lives in `$XDG_CONFIG_HOME/wica/`, `~/.config/wica/` by default. It holds no secret, so it can live in a dotfiles repository. `state.json` holds what the machine writes for itself, which is Wica's address, the machine's identifier, and a reference to its private key. It lives in `$XDG_STATE_HOME/wica/`, `~/.local/state/wica/` by default. The private key lives in the system keychain when there is one, and otherwise in a file only the person can read.

### The machine makes the final decision on what it runs

The machine makes the final decision on what it runs. Its local policy says which folders it exposes, which commands it allows, and which actions need a confirmation on the machine itself. Wica decides what an agent asks for, and the machine decides what it accepts, so a compromised server or a manipulated agent still cannot go beyond the policy. A sandbox, such as bubblewrap or a container, is an optional adapter under the policy.

### A machine offers its tools through Wica's fixed tool list

A machine offers its file and terminal tools, its Local servers, which are the MCP servers that run on that machine only ([ADR 0017](0017-protocols-at-the-edge.md)), and a description of itself, which gives its system, its architecture and its available programs.

Wica holds the configuration of Local servers, so a person configures them once for all their machines ([ADR 0002](0002-wica-is-the-only-host.md)). But the local policy of each machine decides whether that machine runs them.

The tool list of the Machines MCP ([ADR 0006](0006-environments-are-wica-managed-mcp.md)) stays the same whatever the machines offer. The file and terminal tools are fixed tools that take the machine as a parameter. The tools of a machine's Local servers go through two fixed tools, one that lists a machine's tools and one that calls a tool on a machine.

### The machine owns the processes it runs, as tasks

A machine keeps no conversation state, but it owns the processes it runs, such as a development server, a terminal or a long build. Each process is a task in the sense of the MCP Tasks extension, with an identifier, a state, and output that a reader takes from a position, like the streams of [ADR 0011](0011-log-based-sync.md). Wica records which task belongs to which conversation. When the machine restarts, its tasks are gone, and Wica sees that they are gone.

### A call to an offline machine fails or waits

A call to a machine that is offline fails or waits, depending on how it was made. An awaited call fails at once with an offline failure. A background call, instead, waits in Wica until the machine comes back, up to a deadline.

### Wica reaches machines through a port

Wica reaches a machine through a machine-link port, with one adapter per way a machine is connected: in the same process, through a Durable Object on Cloudflare, across processes on Compose, and over HTTP or a tunnel.

## Consequences

Pairing needs a person once per machine.

An agent must pass two barriers to act on a machine, Wica's permissions and the machine's own policy.

The output of a terminal reaches a client as a task's stream.
