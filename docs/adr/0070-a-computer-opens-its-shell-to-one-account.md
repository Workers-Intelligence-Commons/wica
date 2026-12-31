# 0070. A computer opens its shell to one account, and Wica reads no command

Status: enforced, 2026-12-23, by the tests of a machine's settings, which hold the account that opens the shell, the refusal under any other account or none, and the account the system gives rather than the environment. It replaces what [ADR 0012](0012-environment-machines.md), [ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md), [ADR 0052](0052-a-machine-has-few-actions-and-every-use-composes-them.md) and [ADR 0067](0067-a-command-an-agent-runs-has-the-rights-of-the-person.md) say of allowing, refusing or asking about one command. On the computer of a local Wica, [ADR 0071](0071-the-person-opens-a-local-computer-from-the-page.md) lets the person open the shell from the page.

## Context

A machine compared each command with lists of allowed and refused commands. To do so it cut the command where the shell would, and recognized what could hide another command in it. This check had to follow every form the shell knows, and it still limited little, because an allowed program can often start another one.

A command has all the rights of the account that runs it ([ADR 0067](0067-a-command-an-agent-runs-has-the-rights-of-the-person.md)). What matters is therefore which account that is, and the system already knows it.

## Decision

### The settings of a machine name the account that opens the shell

When the machine runs under the account its settings name, its agents run any command. Under any other account, the administrator's included, it refuses every command. When the settings name no account, it refuses every command too, and this is how a machine starts.

### The system says which account the machine runs under

The machine asks the system for its account. It never takes it from what the program that started it says.

### Wica never reads a command to decide

No list of commands exists, and the machine asks nobody about one command. A person can still have every command confirmed on the machine before it runs.

### A Local server follows the shell

A Local server starts with a command line that Wica holds, so it runs only where the shell is open. The settings still say which Local servers run, and the machine asks about one they do not name.

### The limits on folders hold for the file tools

The folders that the settings expose limit the tools that read and write files. They do not limit a command.

## Consequences

Nothing has to follow the forms of the shell or the list of programs. A person can no longer open the shell to a few commands only.

A machine started by mistake as the administrator gives no shell to its agents. Once the shell is open, a command can do all that the account can do. A person who wants a real limit runs the machine under an account with few rights and names that account.
