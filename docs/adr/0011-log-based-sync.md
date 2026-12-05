# 0011. The hub syncs clients from numbered logs it owns

Status: accepted, 2026-12-05

## Context

Clients must read the hub's data and stay current over unreliable networks. Today two mechanisms do it with no shared contract. On Compose, Electric serves shapes of Postgres tables. On Cloudflare, each conversation's Durable Object sends its whole conversation again at every connection, and the list of conversations is read again every 30 seconds. The local hub has no sync.

## Decision

Everything a client reads is a numbered stream. A conversation's stream is its journal, which already numbers its items. A person's index stream carries their agents and settings. Each change to it is written to a change table in the same transaction as the data it changes.

A client reads every stream through one contract, from a position. The hub sends the changes after that position, or tells the client to reload everything when the position is older than the history the hub keeps. Then it sends live changes. The client keeps its last position and resumes from it after a disconnection, a reload or a sleep. It applies each change once, ignores a change it has seen, and resumes from its last safe position when it finds a gap in the numbers.

An action the client sends carries an identifier computed from its content, so the client shows it at once and confirms it when it comes back through the stream.

Text that streams while the model writes is pushed live but is never the source of truth. The settled item and its stored batches are, so a client that misses pieces of text still ends with the right text. When a client falls behind, the hub drops the live pieces it would have to buffer and lets the client catch up from its position.

The hub checks rights when a stream opens and closes the stream when they change.

The stream reaches the client over a WebSocket, with heartbeats that detect a connection that died without closing.

The platforms differ only in how they wake streams. On Cloudflare, the conversation's Durable Object pushes. On Compose, the hub process pushes, and several processes learn of changes through Postgres `LISTEN/NOTIFY`. The local hub pushes within its own process.

## Tests

The sync port has a conformance suite that runs on the three platforms. Beyond it, the sync is tested against the worst conditions that can be imagined, for example a client on 2G in Indonesia, a hub in Greenland and its database further still.

Deterministic simulation runs the client, the hub and the database over a simulated network driven by a seed. The network adds long and changing latency, low bandwidth and loss. It cuts, duplicates, delays and reorders messages, and leaves connections open on one side only. It kills the hub between a database write and its notification, and the database in the middle of a transaction. Clients sleep for days, open several tabs, and change device. The rights of a person change in the middle of a stream. Every scenario ends by checking that the state of each client equals the state of the hub. A failing seed replays the same failure.

End-to-end tests run the real hub and a real client through network emulation, with Linux `tc netem` for the client's link and a fault-injecting proxy such as Toxiproxy between the hub and its database.

## Consequences

Electric is removed, so Compose no longer runs it. Sync is code the project owns. The simulation makes it trustworthy. A new platform implements how streams wake and passes the same suites.
