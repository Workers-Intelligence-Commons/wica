# 0039. When the system keychain does not answer, the command line and the local server keep their keys in files only the person can read

Status: enforced, 2026-12-09, by the tests "the secrets' master key" in `apps/cli/test/local-server.test.ts`, the test "keeps its key in the keychain when it answers, and otherwise in a file only the person reads" in `apps/cli/test/remote.test.ts`, the test "runs the local server and this machine until it is stopped" in `apps/cli/test/start.test.ts` and `packages/machine/test/keys.test.ts`.

## Context

The command line and the local server, which `wica start` runs on the person's computer, each keep a key. The machine of the command line proves itself to Wica with a private key, which [ADR 0012](0012-environment-machines.md) keeps in the system keychain when there is one, and otherwise in a file only the person can read. The local server encrypts the secrets the person saves, such as the key of a model provider, with a master key, but [ADR 0013](0013-secrets.md) keeps that key only in the system keychain.

A system keychain can exist and still not answer. On Linux, Wica reaches the keychain through `secret-tool`, which talks to a Secret Service, such as GNOME Keyring, over D-Bus. In an SSH session, in a container or on a server without a desktop session, there is usually no Secret Service to talk to, so every call to the keychain fails. Until this record, the local server then had nowhere to keep its master key, so saving a secret failed.

## Decision

### A key goes to a file only the person can read when the keychain does not answer

The command line and the local server ask the system keychain first, and keep the key in a file only the person can read when the keychain does not answer or when the system has no keychain Wica knows. That file lies in the folder `keys` of Wica's state folder, `~/.local/state/wica/keys/` by default. The file has the mode 600, so only the person can read and write it, and its folder has the mode 700. Wica also refuses a key file that others can read, as SSH refuses such a key.

The machine key follows this rule when the machine pairs, and the master key at each start of the local server, in the file `wica-master-key.key`.

### A computer whose keychain answers keeps using it

When the keychain answers, the key goes there and never into a file. A master key kept in a file while the keychain did not answer still opens the secrets it encrypted, so a computer whose keychain answers again loses none of them.

### `wica start` says where the master key is kept

At each start, the local server says in one sentence where the master key of the secrets is kept, and why when it is a file, for example "The secrets you save are encrypted with a key kept in /home/ada/.local/state/wica/keys/wica-master-key.key, which only you can read: the system keychain did not answer."

## Consequences

The command line and the local server work on a server reached over SSH, in a container and on a computer without a desktop session, with no step from the person.

In return, a key in a file is protected only by the permissions of the file. So a copy of the person's state folder, such as a backup, carries the master key next to the database whose secrets it opens.
