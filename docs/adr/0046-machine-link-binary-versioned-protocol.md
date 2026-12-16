# 0046. The link between Wica and a machine speaks a binary protocol whose version is agreed when the connection opens

Status: enforced, 2026-12-14, by the tests that read back every frame and every message of a forwarded request from its bytes, generated from a seed, and refuse bytes cut short or in a version the side does not speak, by the tests of the version Wica picks among those a machine offers and of the side its refusal names, by the test of a real machine that offers only an older or only a newer version and hears which side to update, and by the test that no tool call, result, header or body crosses the socket unsealed once the keys are exchanged. That bodies travel as bytes and not as text holds by the format itself; no check measures their size.

## Context

The link between a machine and Wica carries its frames as text. The link is a WebSocket whose frames are sealed once the two sides have exchanged keys ([ADR 0012](0012-environment-machines.md)), and each frame is written as JSON and sealed as text. The frames carry MCP messages, heartbeats and key rotations.

Text frames make the bytes they carry larger. A machine will forward HTTP requests and their responses for Wica ([ADR 0047](0047-machines-forward-http-requests.md)), whose bodies are bytes, often large or streamed. Inside JSON text, those bytes travel encoded as text, which makes them about a third larger and costs an encoding on each side.

A machine can run an older version than the Wica it connects to, because a machine is run by the command line, which its person updates when they choose ([ADR 0037](0037-one-version-for-all-of-wica.md)).

## Decision

### Frames are binary

Every frame of the link is binary, and the link seals bytes. Bytes, such as the body of an HTTP request, travel as they are, without being encoded as text.

### The protocol has a version, agreed when the connection opens

The protocol of the link carries a version number. The machine states the versions it speaks when it opens the connection, before any frame, and Wica picks one that both speak. When the two share no version, the connection is refused, and the refusal says which side must be updated.

## Consequences

Large and streamed bodies cross the link at the size they have.

A change to the frames gets a new version, so Wica and a machine of different versions keep working together as long as they share one.

A machine whose command line predates this record cannot connect to a Wica that follows it, until its person updates the command line.
