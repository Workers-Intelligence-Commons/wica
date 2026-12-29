# 0017. Editors reach agents through ACP in the command line, and other tools through the Wica MCP

Status: accepted, 2026-12-05. [ADR 0079](0079-five-packages-and-five-applications.md) adds the desktop application to its section on ACP in the command line, and [ADR 0090](0090-programs-of-a-computer-share-one-place.md) says where their shared code is.

## Context

People want to use their agents from editors and from tools that already exist, such as Claude Desktop or Cursor.

Wica has one public API and one published client ([ADR 0008](0008-wica-api-and-client.md)).

Wica now deals with four kinds of MCP server, which need distinct names.

## Decision

### ACP lives in the command line

In the command line, `wica acp` is an Agent Client Protocol (ACP) agent that an editor starts. It speaks ACP to the editor and reaches Wica through Wica's client, `@workers-intelligence-commons/wica-client`, so Wica's server does not know ACP.

An ACP session is a view on the conversation of one agent or of one loose thread ([ADR 0014](0014-agents-only.md)), and opening a session again returns to the same conversation. For the length of a session, the editor is a machine in the sense of [ADR 0012](0012-environment-machines.md), so its files and terminals are tools of the session. Permission requests reach the person through ACP's own permission request.

The `acp` package of the SDK accepts any source of sessions behind a small interface, so that a harness in the same process and Wica's client both fit behind it.

During an ACP session, the editor's file and terminal tools are added to the machine that runs `wica acp`, which is already paired with Wica, so the editor needs no pairing of its own.

### The Wica MCP lets other tools drive agents

Wica exposes an MCP server to the outside, the Wica MCP, through which other tools drive a person's agents. Its tools list the person's agents, send a message to an agent, read an agent's conversation from a position, and set a timer. Sending a message returns an MCP task, which the client follows until the agent answers. Clients connect with the OAuth 2.1 flow of [ADR 0016](0016-authentication.md).

### Each kind of MCP server has its own name

| Name          | What it is                                                                                                           | Who uses it                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Machines MCP  | The MCP server Wica serves to its agents, to act on machines ([ADR 0006](0006-environments-are-wica-managed-mcp.md)) | Wica's agents                    |
| Wica MCP      | The MCP server Wica exposes to the outside, to drive agents                                                          | Other tools and agents           |
| Connectors    | Remote MCP servers a person connects, such as Notion                                                                 | That person's agents             |
| Local servers | MCP servers that run on one machine only                                                                             | Agents, through the Machines MCP |

### AG-UI and A2A are left for later

Two other protocols are left for later. AG-UI lets someone else's web interface show an agent. A2A lets agents of other systems talk to Wica's agents.

## Consequences

Any MCP client that supports the OAuth 2.1 flow can drive a person's agents without code written for Wica.

Wica's server speaks neither ACP nor AG-UI nor A2A.
