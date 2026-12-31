# 0071. On a local Wica, the person opens their computer from the page

Status: enforced, 2026-12-23, by the tests of what a computer opens, which hold the real path of a folder, the refusal of a link and of the folders the settings never open, and by the test of a local Wica, where a key with every right opens nothing. It adds to [ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md) and [ADR 0070](0070-a-computer-opens-its-shell-to-one-account.md).

## Context

The person changed what a computer opens by writing its settings, or by answering on its terminal ([ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md)). On a local Wica, the person is in the page and often sees no terminal, so a request was refused without them knowing.

A server that could open a computer from its page would open it to whoever controls that server. A local Wica is different: it runs on that computer, under the account of the person, and already has their rights there.

## Decision

### Only a local Wica opens its own computer from the page

The page opens and closes the folders and the shell of the computer that Wica runs on. The command that starts a local Wica brings this ability with it. No setting turns it on, so a server of several people never has it, and a computer paired with a distant Wica is still opened on that computer alone.

### Only the person in the page decides

An agent proposes to open a folder or the shell, and the person accepts or refuses in the page ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)). No agent and no API key opens anything.

### The person reads what opens

A request shows the full path of the folder, and says whether its files can only be read or also changed. A folder opens to read unless the request says more. A path that goes through a link is refused, because the link could lead elsewhere once the person accepted.

### The machine writes its own settings

The machine checks the folder again when it opens it, and writes its settings itself.

## Consequences

A person can open their projects to the house crab with one button, during setup.

On a distant Wica, an agent whose request is refused asks the person for what it needs in words.
