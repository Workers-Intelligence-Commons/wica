# 0080. An administrator sets Wica on the screen, and its variables only start it

Status: enforced, 2026-12-27, by the conformance suite of the store of the settings on each database, by tests that hold that a saved setting applies in the same process at once and in another one after a few seconds, that it is tried before it is kept, that no answer holds a secret and that nobody but an administrator reads or changes one, by tests that stop a copy of the files midway and open every file at each step, by tests that play random changes, additions, removals and readings on two servers at once and find every file again, by tests of a bucket that has two addresses, of a file found nowhere, of a server that lacks the folder, of a service left for good and found again, of a master key that was lost and of an email service that stopped, by a test of the sentences a wrong start says, by a check that refuses a variable outside the one list, and by browser tests that set the email, the files and a registered service on the screen. No check holds a real email service or a real S3 service. What it says always needs the administrator is replaced by [ADR 0084](0084-a-person-answers-no-ask-or-yolo-and-only-a-person-widens-it.md): it follows the answers a person gives.

It replaces, in these records:

- [ADR 0012](0012-environment-machines.md), the sentence where a setting chooses the suite of the keys of machines;
- [ADR 0015](0015-official-instance.md) and [ADR 0042](0042-official-instance-site-interface-and-server.md), the setting that marks the official instance;
- [ADR 0028](0028-settings-without-secrets-section.md), the section "The administrators' group is named This Wica";
- [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), the setting of the deployment that limits the messages of a guest;
- [ADR 0050](0050-models-through-the-sdk-multi-provider-adapter.md), who turns on a way that carries a condition;
- [ADR 0064](0064-a-service-that-needs-a-registered-client-shows-only-where-the-server-holds-it.md), where the client of a service is given;
- [ADR 0065](0065-each-level-can-set-the-model-used-by-default.md), who sets the default model of the instance;
- [ADR 0072](0072-files-live-in-a-store-of-their-own.md), the sentence where Wica does not start without a store of files.

It adds to [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) what always needs the person's agreement.

## Context

Whoever hosted Wica set it through tens of environment variables, which are texts given to a program before it starts. A change meant editing a file on the server and starting Wica again. A mistake showed one at a time, or only when someone met what did not work.

Some of what they held was known to the administrators and not to whoever runs the server, such as which models people may connect. The administrators already had a group of settings in the interface ([ADR 0026](0026-interface-structure.md)).

Several servers may run one Wica over one database, and some platforms start a program for one request and forget it.

Nobody hosted Wica yet when this was decided, so nothing had to be kept.

## Decision

### A variable exists only for what Wica needs to start

A variable is allowed when Wica cannot run, know its own address, find its database, open its secrets or let people in without it. Everything else is a setting that an administrator changes on the screen. What Wica can make itself, it makes, and what only one deployment needs is fixed in the code.

One list in the code names every variable with what it is for. A name that only a build, a test or a container reads is not a variable of Wica.

### A wrong start says everything that is wrong at once

Wica reads its variables once, before anything else. When some are wrong, it does not start and says all of them together, a sentence each. A sentence names the variable, says what is wrong, says what is accepted, and never shows the value, which may be a secret. A variable that looks like one of Wica's and is none is told too, because it would otherwise do nothing in silence.

### The settings of the instance live in the database

They have a port of their own, with an adapter for each database ([ADR 0010](0010-modules-ports-adapters.md)). Their secrets are encrypted like every other secret ([ADR 0013](0013-secrets.md)). A saved secret is never shown again, on the screen, by the API or to a model. The screen only says that there is one. A saved secret serves only the address and the account it was given for, down to the port and the encryption, so that nobody sends it elsewhere by changing one of them.

A secret that Wica can no longer read, because its master key was lost, is a missing secret. The rest of the setting stays, the screen names the secret to give again, and the setting can be changed or removed as any other.

### Only the administrators of the instance read or change them

This holds for the screen, for the API and for a tool of an agent alike. The group is named "This Wica Instance" and is shown to nobody else.

An agent of an administrator has the same operations ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)). What sends something of the people to another service, and what declares that the terms of a provider are met, always needs the administrator. No rule of permission can answer in their place.

### A saved setting applies without a restart, on every server

The server that saves a setting uses it at once. Every other one reads the settings again before it works for someone, when what it knows is older than a few seconds. When the database does not answer, a server keeps what it last knew. An administrator who opens the settings always reads what was last saved, through whichever server.

### A setting that reaches a service is tried before it is kept

When the service refuses it or does not answer, nothing changes, and the screen says why in a plain sentence. A service that worked and stopped is told at the top of its section when an administrator opens it, with what does not work meanwhile. An administrator can have a trial email sent to an address they give.

### A setting that breaks shuts nobody out

An account that already signed in with its password before any email was set goes on doing so once one is, whether the email service answers or not. Its address stays unconfirmed wherever a confirmed one counts. An account made since then confirms its address first.

Whoever runs the server can remove a setting from there, when no administrator can reach the screen. The place of the files is the exception, because Wica would no longer find them.

### The files are kept where Wica runs until an administrator chooses a service

Wica starts with a place for the files and asks nothing. An administrator may choose a service that speaks S3 instead, and may come back. The screen never takes the path of a folder, because it would let whoever holds an administrator's session write anywhere on the server.

A change copies every file first and changes place after. Until then every file is read where it was, and a file that arrives meanwhile is copied too. The copies left in the former place are removed only once every server uses the new one. A copy that stops anywhere goes on from where it was, and an administrator can give it up at any moment without losing a file.

Two addresses may lead to one place. Wica proves whether they do, by writing through one and looking through the other, before a change begins and again before it removes anything. When they are one, only the address changes. A small object stays in each place and tells it again, so a place whose address stopped is known at another one. When the place in use does not answer and is not known this way, nothing can be proved, and the change is refused.

A copy counts once it was read back whole and compared with the file it was made from. A former copy is removed only by a server that has just seen the file in its new place. A server that does not find a former copy leaves it a while to another one, which may reach it.

A file that is not found is never counted as copied. The change waits, and the screen says how many are missing and what to do. An administrator may go on without them, and Wica then keeps looking for them in the former place. They may also forget a former place, with the files it holds alone. Going on without files that are missing, or forgetting a place that holds some alone, always needs the administrator. They agree to a number of files, and another number is asked again.

When the servers of one Wica do not all reach the new place, such as a folder each has for itself, Wica gives the change up and says so. At any other time, each server looks by itself whether it sees the files of the place in use, and an administrator reads on the screen which server does not, and what to do. A file that stopped arriving holds a change back for an hour at most.

A service that stopped for good can be left. The screen first advises to wait, since it may only be down, and Wica refuses while the service works. It says how many files only that service has and that they cannot come back, and the administrator agrees to that number before anything changes. New files are then kept where Wica runs. Wica erases nothing in the service and forgets its key. If the administrator sets the same service again later, at any address, Wica finds these files again.

### A Wica of one person offers what makes sense for them

It leaves out what is meant for several people, such as the model given to everyone, the messages of visitors and the choice of a place for the files.

### The clients of what signs people in are the choice of an adapter

A provider of models whose sign-in Wica runs itself is an adapter of one port, with a suite that every one of them passes. The libraries that check what a provider signed stay inside the adapters.

## Consequences

Wica starts from a handful of values, and the rest is done by someone who never opens a terminal.

A wrong setting can no longer keep Wica from starting, but an administrator can break the sign-in links of everyone by changing the email. Trying a setting before it is kept makes this rare.

Another server may use the former setting for a few seconds. A copy of the files begins only after them, so that every server knows the new place first.

The key that encrypts the secrets is now needed to start, and whoever loses it loses every saved secret and has to give them again on the screen.

A change of place needs room for all the files twice, until the former copies are removed. Each file is read three times.

A file that is erased while its service is left stays there until Wica is back, and is erased then. A copy that a change of place had already made in that service stays there.
