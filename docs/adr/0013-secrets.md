# 0013. Wica uses secrets without showing them

Status: accepted, 2026-12-05. Its sentence that Wica never sends a secret to a machine is replaced by [ADR 0051](0051-a-secret-goes-through-a-machine-only-for-someone-who-may-use-it.md). Its rule that no browser receives the value of a secret is replaced, for a secret that Wica makes, by [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md). [ADR 0060](0060-a-conversation-shows-what-happened-in-the-order-it-happened.md) adds the values that a tool call shows, which Wica's server hides from browsers, except in a request for permission when the person asks to see them.

## Context

Wica holds secrets that act for people, which are model keys and tokens, the secrets of Connectors ([ADR 0017](0017-protocols-at-the-edge.md)), and OAuth tokens. Today one instance key, given in `WICA_INSTANCE_KEY`, encrypts all of them with AES-GCM. Agents run without the person present. The text an agent reads can try to make it reveal what it knows.

## Decision

A `secrets` module owns the secrets of Wica. Each secret has an owner, which is the instance, an organization or a person ([ADR 0004](0004-ownership-and-visibility.md)). Members use the secrets of their organization within their quotas ([ADR 0005](0005-hierarchical-quotas.md)).

Secrets are encrypted with envelope encryption. Each secret is encrypted with its own data key, and a master key encrypts the data keys. The master key sits behind an adapter, which can be an environment variable, a key management service such as AWS KMS, Vault or the Cloudflare Secrets Store, or the system keychain for the local server. When the master key changes, Wica encrypts the data keys again and leaves the secrets as they are. The encryption is AES-256-GCM.

A secret is written and never read back. No browser, command line or model receives the value of a secret. Wica uses a secret only at the moment of a call, in the authenticated `fetch` it gives to the harness, so an agent never has a secret in its context.

Only one turn at a time refreshes an OAuth token, because many providers rotate refresh tokens and revoke access when one is reused. One turn claims the refresh with a conditional write before it calls the provider, and the other turns wait and read the new token.

The secrets a machine needs, such as a token for `git push`, stay on the machine in its own keychain. Wica never sends a secret to a machine.

Secrets that only a person's own key can open may come later as an option. Such a secret is usable only while that person has a session open.

## Consequences

Someone who steals only the database cannot read any secret. An agent can use a secret but cannot reveal it. A permanent agent can use the secrets of its owner while nobody is there.
