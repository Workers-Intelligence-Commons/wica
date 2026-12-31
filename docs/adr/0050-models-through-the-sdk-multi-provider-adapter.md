# 0050. Wica reaches models through the SDK's multi-provider adapter, signs people in itself, and offers each provider's ways in the order people prefer

Status: enforced, 2026-12-16, by tests that hold that the providers come in the order of the table with their sign-in before their key, that the ChatGPT plan and OpenCode Go stay off until an administrator turns them on, that the ChatGPT sign-in registers the installation and keeps the plan only once OpenAI granted it, that OpenRouter's sign-in yields a key, that the official instance alone links Claude organizations and bills each call to the linked profile, and that a model's price comes from the provider's description. That every call goes through the multi-provider adapter, and that Wica no longer depends on pi-ai, no check holds. Its table lets a model server speak Chat Completions as well as Responses, which replaces the section of [ADR 0049](0049-model-servers-reached-directly-or-through-a-machine.md) where a model server speaks Open Responses. [ADR 0055](0055-mistral-with-an-api-key.md) adds Mistral to that table. [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces who turns on a way that carries a condition, which is an administrator on the screen.

## Context

Wica reaches hosted models through the pi-ai library, which offers sign-ins that providers forbid. The SDK's model adapter is built on pi-ai, and Wica runs the subscription sign-ins that pi-ai offers ([ADR 0022](0022-bring-your-own-model-access.md)) and takes the prices of models from its catalog. pi-ai still signs in to Claude Pro and Max, which Anthropic forbids to third-party applications, and its requests present themselves as Claude Code. [ADR 0045](0045-subscription-sign-in-only-where-the-provider-allows-it.md) already limits the sign-ins Wica offers to those the provider's terms allow, but every call to a hosted model still goes through pi-ai.

Providers share a few model APIs and differ in how they are reached. Many speak Chat Completions or Responses, as OpenRouter and model servers do, while Anthropic speaks Anthropic Messages and Google speaks Gemini. What differs is the way a person connects, the place of the credential, and a few details, such as the session header that OpenCode Go asks for.

The SDK now describes a multi-provider adapter, which speaks those four APIs and describes providers as data. It holds only the ways that any third-party application may use, and it never signs anyone in. Wica receives it with a release of the SDK ([ADR 0001](0001-agent-sdk-in-its-own-repository.md)).

People prefer to use the subscription they already pay for over an API key, which they have to create, copy and keep safe.

## Decision

### Wica calls the API of every model through the SDK's multi-provider adapter

Wica calls the API of hosted models and of model servers only through the SDK's multi-provider adapter. With each call, it gives the adapter the credential of the one who pays for the agent ([ADR 0022](0022-bring-your-own-model-access.md)), a way to send requests, directly or through a machine ([ADR 0047](0047-machines-forward-http-requests.md)), and the context of the call, which names the conversation. Wica no longer depends on pi-ai.

### Wica signs people in itself

Wica runs the sign-ins of the providers, with the clients it registers with each of them, keeps the credentials as secrets of their owner ([ADR 0013](0013-secrets.md)) and refreshes them.

A way that a provider approved for Wica alone, such as an agreement of the official instance ([ADR 0015](0015-official-instance.md)), lives in Wica and not in the SDK.

### Wica turns on a way that carries a condition only where Wica meets it

The adapter keeps off a way that a provider opens only to a kind of application, until the application declares that it meets the condition. Wica is an open-source coding agent, so it turns on such a way where its deployment meets the condition, and nowhere else. The operator turns each such way on with a setting of the deployment, without changing the code. The operator of a deployment that a person runs for themselves may turn on the ChatGPT sign-in, which OpenAI opens to open-source applications that run where their user is. The official instance turns it on only once OpenAI approves it.

### Each provider is offered in the order people prefer

Wica offers each provider's ways in the order below, the preferred one first. A way that a provider's terms do not allow is not offered, whatever its place.

| Provider      | Preferred way                                                                                                                           | Other ways                                                                           | Last resort |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------- |
| OpenAI        | Sign-in with a ChatGPT subscription, then calls to the API                                                                              |                                                                                      | API key     |
| Anthropic     | Linked billing of a Claude Platform organization, on the official instance                                                              |                                                                                      | API key     |
| Google        | API key                                                                                                                                 | Sign-in with a Google AI plan, if Google lists Wica among the applications it allows |             |
| xAI           | Sign-in with a Grok subscription, once xAI's documentation allows it                                                                    |                                                                                      | API key     |
| OpenCode Go   | API key of the subscription                                                                                                             |                                                                                      |             |
| OpenRouter    | Sign-in                                                                                                                                 |                                                                                      | API key     |
| Model servers | Address of a server that speaks Chat Completions or Responses ([ADR 0049](0049-model-servers-reached-directly-or-through-a-machine.md)) |                                                                                      |             |

### The prices of a model come from a catalog that Wica does not take from pi-ai

Wica counts the cost of a model's calls ([ADR 0028](0028-settings-without-secrets-section.md)) at prices that come from a catalog of models other than pi-ai's.

## Consequences

A person can use their OpenCode Go subscription in Wica, and their ChatGPT subscription where OpenAI's terms allow Wica's sign-in. A person with Claude Max can use the API credits their plan includes, through an API key.

A Claude subscription is not offered, because driving Claude Code with it from another application needs Anthropic's approval, which Wica does not have. GitHub allows a Copilot subscription in another application through GitHub's own runtime, which is outside this adapter, so a later record decides how Wica runs it.

A bug fixed in the code of one model API is fixed for every provider that speaks it.

Wica has to register its own client with each provider whose sign-in it offers, and to keep the sign-ins and their refresh working itself.
