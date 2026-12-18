# 0047. A machine forwards HTTP requests for Wica, to the destinations its person allows

Status: enforced, 2026-12-16, by the conformance suite of the machine links, which every adapter runs, the Durable Object one in Miniflare included, and which holds that a request and its response cross whole and streamed, that requests at the same time do not wait for one another, that a body nobody reads holds only its window, that an abort or a cancel reaches the machine, that the machine's refusal comes back as it gave it, and that an offline machine fails at once. A real machine forwarding to services on the same computer holds the rest: the headers of one connection removed and the others kept, a compressed body kept compressed, events streamed, a request stopped at the service when Wica aborts it, a destination the settings do not allow, a deny rule over an allow rule, a redirection to a refused destination, a link-local address, an offline machine, and the authorization asked as for the machine's other actions. Tests of the Connectors hold that a Connector is reached through the machine whose identifier it kept and never another of that name, for the agent that calls it and for the person who signs it in, its OAuth sign-in and the refresh of its tokens included, that a person or an agent that may not use the machine never reaches the Connector through it, and that an offline machine fails with words that name it, for the agent and for a sign-in; the conformance suite of the Connectors' storage, which every adapter runs, holds that a Connector keeps the identifier of its machine. Wica gives agents no tool to forward requests, which no check holds.

## Context

Some services can only be reached from a person's machine. A model server can listen on that machine alone, and a service can live on a private network that the machine belongs to, such as a Tailscale network. For example, a llama.cpp server can run on a person's Windows computer and answer only on their Tailscale network.

Wica reaches a machine through a link that the machine opens, in every kind of deployment, including Cloudflare Workers ([ADR 0012](0012-environment-machines.md)). Today that link carries the machine's tools and its Local servers, but no HTTP request to another service.

The agent harness never connects to a service itself, so the application decides which way its requests travel. Each adapter of the harness that reaches the network receives from the application a function that sends HTTP requests, and the adapters of model servers and of remote MCP servers both reach them over HTTP.

## Decision

### A machine forwards HTTP requests and streams their responses back

Wica can ask a machine to send an HTTP request to a destination and to stream the response back to Wica. Wica always reads the response, then hands it to whatever made the request. A machine forwards HTTP requests only, and opens no other kind of connection for Wica.

### The forwarding is transparent

The machine sends the request as Wica gave it and returns the response as the destination gave it, as it arrives. It changes nothing but the headers that HTTP limits to one connection, which a proxy must remove. A compressed body stays compressed.

The link carries the meaning of a request, which is its method, its target, its headers and its body, and not its bytes on the network. The machine's HTTP client picks the version of HTTP it speaks with the destination.

Wica can cancel a request it forwarded, and the machine then stops it. Requests forwarded at the same time do not wait for one another.

### A machine forwards nothing until its person allows a destination

A machine's settings list the destinations it may forward to, and the list is empty by default. The machine checks each request against that list on the address its name resolves to, and checks each redirection again. Link-local addresses, where cloud providers serve the metadata of a virtual machine, are never allowed. A request to a destination that the settings neither allow nor deny follows [ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md).

### Forwarding is an action on a machine like the others

The authorization of Wica decides who may forward through a machine, as it decides who may use any other action of that machine ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)). Neither Wica's server nor the agent harness holds a rule for forwarding alone, and only the machine's settings name the destinations it forwards to.

### One port of Wica forwards for every use

Wica forwards through one port, which gives a function that sends HTTP requests through a given machine, for a given principal. Every adapter of the link to machines carries forwarding and passes that port's conformance suite.

The same function serves the model servers of [ADR 0049](0049-model-servers-reached-directly-or-through-a-machine.md), the Connectors, which are remote MCP servers reached over HTTP ([ADR 0017](0017-protocols-at-the-edge.md)), and the tools that Wica may give agents later. Wica gives agents no tool to forward requests for now. An agent can already send a request through a machine's terminal, when the machine's settings allow the command.

## Consequences

Wica reaches a model server or a Connector that only a person's machine can reach, in every kind of deployment, as long as that machine is connected.

A machine becomes a way into its person's networks, which only the destinations its person allows open.

A request through a machine fails when the machine is offline, as every call to an offline machine does.

A machine's terminal can still send requests to any destination its commands reach, since the list of destinations does not govern the commands it runs.
