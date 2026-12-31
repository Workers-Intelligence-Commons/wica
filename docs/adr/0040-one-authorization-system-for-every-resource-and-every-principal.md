# 0040. One authorization system decides for every resource and every principal

Status: enforced, 2026-12-09, by a walk of the API and the administration, of the machines, of the Wica MCP and of the streams, which refuses everything and checks that every route asked the authorization port, and by the test "every source of tools asks the one authorization, and gives nothing it refuses", which does the same for every source of an agent's tools. The conformance suites of the authorization port and of organizations hold the placement rule, the narrowing of agents, the cascade of rules, the setup token and the last administrator. The pages of the interface, which are the setup token in Profile, the resources of a Wicamarade in its room and the rules of each level in Settings, follow the decision, but no check holds them. It replaces [ADR 0004](0004-ownership-and-visibility.md), [ADR 0020](0020-authorization-with-fixed-roles.md) except its fixed roles, the section "Guests are part of every server" of [ADR 0016](0016-authentication.md), [ADR 0029](0029-guest-chat-on-other-sites.md), the section "No separate token administers Wica" of [ADR 0030](0030-administration-and-directory-roles.md), and the section "The first person of a fresh instance becomes its administrator" of [ADR 0036](0036-administrators-decide-who-creates-an-account.md). Its rule that an agent places nothing is replaced by [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md). Its rule that a sub-agent gets at most what its parent has is replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md). [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces the setting of the deployment that limits the messages of a guest. The visibility of a resource, that nobody but its person reaches a conversation, and that a kind the person chose nothing for gives every resource of it, for a skill someone else wrote, are replaced by [ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md). What a guest is, except their limits and their being forgotten, is replaced by [ADR 0083](0083-a-guest-is-a-person-whose-proof-is-a-key.md). Where the person gives the setup token, and the recovery command, are replaced by [ADR 0081](0081-one-way-in-at-a-time-and-accounts-that-belong-to-wica.md). [ADR 0084](0084-a-person-answers-no-ask-or-yolo-and-only-a-person-widens-it.md) replaces the section "Rules on tool calls cascade from the instance to the agent".

## Context

Wica decided who may do what in several places that did not agree. [ADR 0004](0004-ownership-and-visibility.md) gave every resource an owner and a visibility, and [ADR 0020](0020-authorization-with-fixed-roles.md) put every decision behind one authorization port with fixed roles. In practice, each kind of resource kept its own rule. Connectors, skills, machines, secrets and model accesses each described their owner with a type of their own, and each module checked who may share with an organization or with the instance in its own code. Some paths did not ask the port at all, for example the tools of a skill a guest used.

The administrators of an instance came from two sources besides the database. `WICA_ADMINS` named them in the configuration ([ADR 0030](0030-administration-and-directory-roles.md)), and the first person of a fresh instance became one ([ADR 0036](0036-administrators-decide-who-creates-an-account.md)). So whoever reached a fresh instance first could take it over. Because `WICA_ADMINS` lived in the configuration, the database alone could not say who administers the instance.

Guests were a separate kind of principal with their own checks ([ADR 0016](0016-authentication.md)). Other sites could also hold a guest chat through an embedded element ([ADR 0029](0029-guest-chat-on-other-sites.md)).

An agent got every resource of its person, except Connectors, of which it got only those its person chose for it ([ADR 0033](0033-cache-kept-unless-the-person-rewrites.md)).

The owner of Wica decided to make one system of all this.

## Decision

### Every resource has an owner, a visibility, and one placement rule

Connectors, machines, skills, model accesses, secrets and agents each have an owner and a visibility. The owner is the instance, an organization or a person. For every kind of resource, the code describes the owner with one type, `Owner`, in `packages/wica/src/orgs/port.ts`. In the same way, one function, `placed` in `packages/wica/src/authz/port.ts`, turns a resource of any kind into what the authorization port reads. Every route answers with the same helpers, `authenticated`, `gate` and `denyOwn` in `packages/wica/src/authz/http.ts`, so a refusal reads the same everywhere.

One rule decides where a resource may be placed, whatever its kind. A person keeps a resource they own private without asking anyone. But sharing it with an organization, or giving it to an organization, takes an admin or an owner of that organization. Sharing it with the whole instance, or giving it to the instance, takes an administrator of the instance. An agent places nothing, because sharing is a choice of its person.

Every route of the API, every stream, every source of an agent's tools and every tool of the Wica MCP asks the one port before it acts.

### An agent is a principal whose rights are narrowed

An agent acts with the rights of its person, narrowed by what its person gave it. For each agent, the person chooses which of their usable Connectors, machines, skills and model accesses it gets. A kind the person chose nothing for gives the agent every resource of that kind the person may use. This extends to every kind what [ADR 0033](0033-cache-kept-unless-the-person-rewrites.md) decided for Connectors, so a change rewrites the conversation at the next message.

An agent never gets more than its person may use, because the port checks the person's rights before the agent's grants. In the same way, a sub-agent gets at most what its parent has. So when a parent loses a resource, every sub-agent below it loses it too.

### Rules on tool calls cascade from the instance to the agent

Rules on tool calls are set at four levels, and a lower level can only make the answer stricter. A rule on tool calls allows a call, asks the person first, or denies it. The four levels are the instance, an organization, the person and the agent, and Wica reads them in that order. The organization whose rules apply is the one the conversation spends for.

Each level is set by whoever administers it. An administrator of the instance sets the rules of the instance, an admin or owner of an organization sets those of the organization, the person sets their own, and the agent's person sets those of the agent.

### Wica decides who uses a machine, and the machine still decides what runs on it

Wica asks the same port whether a principal may use a machine, and whether a person may share it. The machine's settings file still decides what runs on it ([ADR 0012](0012-environment-machines.md)), so a machine refuses what its owner forbade even when Wica allowed it.

### Organization roles stay owner, admin, member and viewer

The roles of [ADR 0020](0020-authorization-with-fixed-roles.md) stay fixed, so an organization gives its members no other role.

### No administrator reads another person's conversations

No administration route returns the content of another person's conversations or the names of their agents. An administrator of the instance or of an organization sees costs and usage instead, and can delete an account ([ADR 0027](0027-trash-and-account-deletion.md)).

### The database alone says who administers the instance

The administrators of the instance are the rows of the `instance_admins` table, and nothing else names one. So `WICA_ADMINS` and the rule that made the first person an administrator are removed.

A fresh instance, which has no administrator, makes a one-time setup token. Wica stores only the token's SHA-256 hash and prints the token in its log. On a server, Wica prints the token each time the server starts without an administrator. On Cloudflare, the hourly cron trigger prints a new token while the instance has no administrator. The operator reads it with `wrangler tail` or in the Worker's logs in the Cloudflare dashboard. Each new token replaces the earlier one.

A person signed in by any method sends the token to `POST /api/admin/setup`, or types it in Settings, under Profile, and becomes an administrator. The token works once, even when two requests send it at the same time, because the store takes it and names the administrator in one transaction. While the instance has no administrator, anyone who reaches it may create an account, so that the person holding the token can sign in.

Administrators name other administrators in Settings. The store refuses to remove the last administrator, and it makes that check in the same transaction as the removal. The last administrator may still delete their account when no other account remains, and the instance then makes a new setup token.

An operator who lost every administrator runs a recovery command on the server, which makes an account an administrator, named by its confirmed email address or by its id. In the Docker image, that command is `node main.js admin grant <email or account id>`.

In the single-person mode of the local server ([ADR 0003](0003-wica-for-a-single-person.md)), the one person is the administrator.

### A guest is a person who has no account yet

A guest is an ordinary person of Wica, whose identifier starts with `guest:` and who has no way to sign in. They go through the same port as anyone. Their limits are rules of that port, which give a guest no agent, no settings and no machine, and a number of messages per day that the setting `WICA_GUEST_DAILY_MESSAGES` of the deployment sets. When a guest creates an account, the account takes the guest's conversations. A guest who sent no message for 30 days is still forgotten, as [ADR 0029](0029-guest-chat-on-other-sites.md) decided.

### Other sites hold no guest chat

The guest chat on other sites is removed, with its element, its package, its route `/auth/embed` and the setting `WICA_EMBED_ORIGINS`. A guest now reaches Wica only through its own interface.

## Consequences

A new kind of resource gets the owner, the visibility and the placement rule by calling `placed`. The walk tests then fail if one of its routes or tools does not ask the port.

A member of an organization can no longer share their own Connectors or skills with it, unless an owner or an admin of the organization makes them an admin.

An operator of a fresh instance must read its log once to administer it. Whoever reaches the instance before the operator can still create an account, but can no longer administer it. On Cloudflare, the token can take up to an hour to appear after the deployment.

Choosing a machine, a skill or a model for an agent now costs what choosing a Connector costs, because the next message reads the conversation again from its start.

The migration `0027_one_authorization` adds the tables `permission_rules` and `setup_tokens`, the columns of the agents' grants and rules, and a person for each existing guest, in Postgres and in SQLite, D1 included. An instance updated from an earlier version keeps the administrators its database holds. The people `WICA_ADMINS` named had no row in `instance_admins`, so the update takes the right from them. An administrator can name them again. When the instance has no administrator left, they can also get the right back with the setup token, which the instance then prints, or with the recovery command.
