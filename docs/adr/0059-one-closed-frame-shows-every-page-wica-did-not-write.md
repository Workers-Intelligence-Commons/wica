# 0059. One closed frame shows every page that Wica did not write

Status: enforced, 2026-12-30, by a test that no other part of the interface makes a frame, by tests of the policy of a page, of the addresses it reaches, of what it may call and of the messages it sends, and by browser tests of a page a Connector brought and of one an agent wrote. Two parts are not yet followed: Wica keeps nothing of what a page asks to save, and does not show the person which addresses the page of a Connector reaches. It adds showing a page to the tools that the default rules of [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) allow.

## Context

Text is not always enough for what an agent has to show. For example, an agent that sorts a person's papers could show them in a table where the person ticks those that are done. A model can write such a table as a page, in HTML with a little JavaScript.

A Connector, which is a remote MCP server that a person connects ([ADR 0017](0017-protocols-at-the-edge.md)), can also bring pages. MCP Apps is an extension of MCP through which a server gives a page with one of its tools, for example a calendar, and the application shows it in the conversation. The design of the WIC Agent SDK, the harness that Wica builds on, has the SDK handle the extension and leave to the application what needs a screen or a person.

Either kind of page can be harmful, because Wica did not write it. A text that an agent read somewhere can lead it to write such a page, and a Connector can send one. A browser gives a page the identity of the address it comes from, so a page with Wica's identity could read what Wica keeps in the browser and call the server as the person.

A page without Wica's identity can still send what it shows to another address. It can load something from that address, go there itself, or open a direct connection to another computer (WebRTC). In Chrome, the content policy that a page is served with stops only the first of these.

MCP Apps asks a web application to show pages from a second address, so that they have another identity. Someone who hosts Wica for themselves would then have a second address to set up, while they expect to give Wica one address and nothing else.

## Decision

### One component shows every page that Wica did not write

A page written by an agent and a page brought by a Connector are shown by the same component, in the same format, which is the one of MCP Apps. The component holds the page in a frame, which is a part of a page where the browser shows another page. No other part of the interface makes a frame, so there is one place to secure and to check.

### The frame gives the page no identity

The frame tells the browser that the page has no identity, not even that of the address it comes from. So the page cannot read the rest of the interface, the cookies of Wica or what Wica keeps in the browser. Opened outside Wica, the frame shows nothing, because only Wica's interface gives it a page.

Wica serves the frame from an address it already has, so whoever hosts Wica sets up no second address for pages. This departs from MCP Apps, which asks for a frame that keeps an identity at a second address. On the official instance, the interface and the server each have their own address ([ADR 0042](0042-official-instance-site-interface-and-server.md)). Either one can serve the frame, because the page gets the identity of neither.

A page without an identity can keep nothing in the browser, so Wica keeps for it what it asks to save, up to a set size, and gives it back to that page alone. Erasing the conversation erases it too.

### A page reaches no address that was not declared, and gets no camera, microphone, location or clipboard

A page written by an agent reaches no address. A page brought by a Connector reaches only the addresses that its server declared, and the person can see which ones. Wica refuses a declared address that is its own or on a local network. The frame closes every other way out that the browser gives a page, which includes going to another address and opening a direct connection to another computer.

A browser that cannot close all of these ways out shows the page without running its JavaScript. The person can then read the page, and can let its JavaScript run after Wica tells them that the page could send out what it shows.

No page gets the camera, the microphone, the location or the clipboard.

When a page asks to open a link, Wica shows the person the whole address and opens it only if they accept, because an address can carry data out.

### What a page asks for goes through Wica, and a click in it is never an agreement

Besides opening a link and saving something, a page can only send a message to its agent, which is the agent that wrote the page or whose call brought it. The agent sees that the message comes from a page. A page brought by a Connector can also ask for a tool of the account that brought it, and of no other account of that Connector ([ADR 0024](0024-connector-catalog-and-accounts.md)). Such a call follows the permissions of the page's agent, like a call the agent makes itself ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)).

When what a page asks for needs an agreement or a secret, Wica asks the person outside the frame. Nothing that comes from a page counts as an answer of the person to such a request, because the page could draw a button that says something else than what it does.

Wica passes on one message for each time the person acts in the page. Otherwise a page could make an agent reply again and again without the person asking for anything, and each reply can cost money. Such a message is not a word from the person for the limit on exchanges between agents ([ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md)).

A call that the rules allow can run as soon as the page opens, up to a set number of calls. Wica asks the person about a call that needs their agreement only after they acted in the page, so a page cannot cover them with requests.

### The person always sees where a page begins and who made it

The frame has a visible edge and names the agent or the Connector that made the page. A page never covers the rest of the interface, and the person can close it.

### An agent shows a page with a tool, and gives a text with it

An agent shows a page with a tool, which the default rules allow ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)). With the page, it gives a text that says the same thing, for the places that show no page, for example an editor. To change a page that is shown, the agent sends it new data.

## Consequences

A page of a Connector that needs an identity can work only in part, or not at all. It can keep nothing in the browser by itself, and a server that accepts only known addresses can refuse its requests.

A page of a Connector that calls a tool as soon as it opens gets nothing from that call until the person acts in the page, unless a rule allows the call.

In some browsers, a page does nothing until the person lets its JavaScript run.

A page written by an agent cannot load a library, a font or a picture from elsewhere, so the agent puts everything in the page.
