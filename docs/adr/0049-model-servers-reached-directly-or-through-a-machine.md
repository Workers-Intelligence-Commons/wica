# 0049. A person, an organization or the instance adds a model server, which Wica reaches directly or through a machine

Status: enforced, 2026-12-16, by the conformance suite of the models' storage, which every adapter runs, and which holds that an owner keeps its servers and forgets them with its access, and by tests that hold that a server is kept only once it answered with the key it was given at an address it can have, that its listed models are offered at the size it gives, that a server behind a machine is reached through that machine for the person who adds it and for the agent that calls it, as the authorization decides, and that an agent reaches no server of another payer. Its rule that a model server speaks Open Responses is widened by [ADR 0050](0050-models-through-the-sdk-multi-provider-adapter.md), where a server may also speak Chat Completions.

## Context

Each person, organization and instance brings its own access to models ([ADR 0022](0022-bring-your-own-model-access.md)). That access goes to hosted providers, with a key or a subscription.

Some people run models themselves, on a server of their own such as llama.cpp, vLLM or Ollama. Such a server often answers only on the person's computer or on their private network, and a machine can forward requests to it ([ADR 0047](0047-machines-forward-http-requests.md)).

The agent harness has a model adapter for servers that speak Open Responses, an open format for model responses that grew out of OpenAI's Responses API. llama.cpp answers on the route of that format. It also lists its models without waking a model that it unloaded after a time without requests.

## Decision

### A person, an organization or the instance adds a server that speaks Open Responses

A person, an organization and the instance can each add a model server that speaks Open Responses, by giving its address, as they connect any other access to models. Wica reaches the server either directly or through a machine that its owner chooses and may use. When the server asks for a key, the key is a secret of its owner ([ADR 0013](0013-secrets.md)).

### Wica lists the server's models

Wica asks the server which models it serves, and the person picks one of them in the composer, as for any other model.

### The interface shows the path to the server

When a person adds a model server, the interface shows the path that its requests will take, from Wica through the machine, if there is one, to the server. A person who adds a server reached through a machine thus sees that the machine acts as a proxy between Wica and the server.

## Consequences

A person can use a model running on their own computer, or on a computer of their private network, from every kind of deployment of Wica.

A model reached through a machine is available only while that machine is connected.
