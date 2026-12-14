---
name: wica-interface
description: Use before any change to Wica's interface, which covers its screens, layouts, components, icons, toasts, interface texts and visual design, whether you design, build, review or mock up the change. Also use it when deciding whether a new component belongs in the WIC design system or in Wica.
---

# wica-interface

This skill says how the interface of Wica looks and behaves. The WIC design system ([`vendor/wic-design-system`](../../../vendor/wic-design-system)) gives the inks, the type, the shapes and the components, and [its README](../../../vendor/wic-design-system/README.md) holds its rules, so read it first, because everything here is built on it. The design system is written for pages, where everything is shown. Wica is an app people live in every day, so this skill adds what the design system lacks: where the eye goes, what to hide, where things live, and how the Wicamarades show themselves.

Every rule below comes with a test and with the owner's reaction that led to it, written on a line starting with "From:". When a reaction of the owner's changes a rule, the rule changes here, not in a note beside it. Rules marked **[DS candidate]** would hold for any app of the association, so they move into the design system's README once the owner agrees. Rules that already moved say so, and the design system's README is then their reference.

## Who the interface is for

Two people decide every screen.

- A person who knows chat apps and nothing about agents, tools or machines must understand alone: "I have a Wicamarade, I talk to it, I ask it things." What a Wicamarade can do is explained by the Wicamarade itself, in conversation, not by the interface.
- A person with a motor disability who uses a mouse, a phone and dictation must do every common action in one click or one dictated sentence.

Test: name the three things a person most often does on the screen. If one of them takes more than one click from where the person already is, or cannot be done by sending one sentence to a Wicamarade, the screen fails.
From: the owner's mother must understand alone; the owner leaves Claude.ai for Wica and needs every common action in one click or one sentence.

## Wica is rooms you move through

Wica is a place, not a report. Each Wicamarade has a room, Home is the hall where the person arrives, and Settings is a room too. The person goes into a room to do something there, and comes back to the hall.

- **The hall (Home)** has one door per Wicamarade of the current organisation, each in the Wicamarade's ink with its crab. A door whose Wicamarade waits for the person is bigger and in front, with the request pinned beside it. A door for a new Wicamarade closes the row.
- **A room** has a wall at the top: the Wicamarade's name in cut lettering, its crab standing on a cut bar of its ink, a way back to the hall, the toast slot and the room's search. Under the wall come the conversation, then the composer.
- **The wall holds what the person does on most visits, and nothing else.** What a room offers only sometimes, such as giving a tool, renaming, stopping the Wicamarade or putting it in the trash, waits in one menu of words behind the three dots; the trash stands last there, after a rule, in red-ink, so that a hand aiming at another row cannot reach it. A row of bare icons leaves the person guessing, and on a phone there is no hover to ask. The design system's README holds this rule for every app, under "Shown or hidden", and its Menu draws the menu.
- **Moving** into a room plays the door every time. The room opens like a door from the side it was entered, in under 500 ms, and the crab walks in. Under `prefers-reduced-motion` the room simply appears.

Test: from any screen, the person can say which place they are in and how to get back to the hall by reading the screen alone, because it shows either a wall with a name and a way back, or the hall itself. A screen with no wall that is neither the hall nor setup fails. On a room's wall, count the icons that are not the way back, the search or the dock: more than the button of the menu fails.
From: "the goal is playful, a sandbox: an environment you move through, I go into this room, I do this there"; the owner chose rooms as places, and the door plays on every entry. The wall was five bare icons with the trash among the everyday ones, and a phone has no hover to ask what they do.

## Play, not a display

The interface is playful, so crabs move and pieces of paper are pasted, tilted, picked up and put down. It is never a grid of boxes that shows everything it knows. Play never slows a common action and never hides where to act.

- Things a person handles, for example a request, a card of setup or a door, are pieces of paper with the design system's cut edges, never a regular grid of identical rectangles. The paper scrap behind them may tilt by `tilt-1` or `tilt-2`, while the text on it stays level, because the design system never turns text beyond `tilt-1`, and only on a badge of one or two words.
- A screen shows what the person came to do and what they can do next. What Wica knows besides goes behind an icon, a tab or a fold (see "Shown or hidden").
- A crab moves only to say something true: it walks in when its room opens, works while its Wicamarade works, and is still otherwise.
- A person gives a tool (a Connector) to a Wicamarade by dragging the tool onto the Wicamarade's door. Because some people cannot drag, the same gift is also one click away and reachable by keyboard.

Tests: (1) Take a screenshot. If more than half of its visible blocks are same-size, untilted rectangles in a regular grid, it fails. (2) List every piece of information on the screen. Each one the person does not need on most visits fails if it is shown in full rather than behind an icon, a tab or a fold. (3) Time each common action with and without motion. If motion adds a wait before the person can act, it fails. (4) Give a tool to a Wicamarade once by dragging, once by clicking and once by keyboard alone. If one of the three cannot be done, it fails.
From: version 1 was "too square", "too much I show you things", "cluttered"; the aim is playful, a sandbox; dragging a tool onto a door is in the first version.

## One focal point per screen

Every screen has exactly one place where the eye goes first, and it is what the person most likely came to do.

- The focal point is the only element with the strongest weight: the largest reading type of the screen (the 24px gothic `title` or larger, or cut lettering), a strip of tape, and the screen's only red-filled button. It casts no resting shadow, because the design system keeps `shadow-misprint` for hover.
- Priority, highest first: something that blocks the person (a broken key, a permission, a question), then the newest result to read, then the composer. When something waits in the room, it is the focal point and the composer's Send button turns ink. When nothing waits, Send is the red button.
- Everything else steps back. Past messages are slightly faded so that the newest leads, but never below the contrast the design system requires. Lists are small gothic, and the empty space around the focal point stays empty.

Test, with a screenshot: count the red-filled buttons and the strips of tape. If there is more than one of either, or they are not on the same element, it fails. A sheet with the misprint shadow while nothing is hovered fails too. Then blur the screenshot strongly, and the first shape you see must be the focal point. Last, measure the contrast of a past message's text against its ground, which fails under the design system's 4.5:1.
From: "v1 lacks a clear hierarchy: you do not know where the eyes should go first. Every screen must have one obvious first place for the eye"; past messages are slightly faded, never below the required contrast. The design system's README holds the rule of one focal point for every app, under "Hierarchy".

## Global things on the outermost layer

The screen is layered from the outside in, and each thing lives in the outermost layer it belongs to.

1. **The rail** (far left on desktop, the top bar on the phone) holds everything global: Home with the count of what waits, the organisations, search across everything, the month's cost as a small meter, Settings, and the person's menu (profile, sign out).
2. **The sidebar** holds only the rooms of the current organisation: its Wicamarades, their Wichilds folded under them, the quick questions, and at the end of the list, quietly, "New Wicamarade" and "Quick question".
3. **The main column** is the room the person is in.
4. **The right dock** is the back room of a Wicamarade's room. The hall and Settings have no dock.

Test for each control: "Does it act on the room I am in?" Then it is in the room or its dock. "On this organisation's list of rooms?" Then it is in the sidebar. "On everything, or on me?" Then it is in the rail. A control found in a deeper layer than its answer fails, and so does a global control that appears in two layers.
From: "Settings and everything global go to the outermost layer, not inside the sidebar; strip the sidebar to what belongs to the current room"; the hall and Settings have no dock.

## Costs: a meter everywhere, the details one click away

The person sees what Wica costs without looking for it. The rail's meter shows the month's cost on every screen that has a rail, and the hall shows it too, small. One click on either opens the cost day by day as bars. Use through a subscription is counted in dollars at the provider's prices, so that it can be compared with paid keys, and its tooltip says that it costs nothing extra.

Tests: (1) On every screen with a rail, the meter is visible. (2) From the meter or from the hall's cost, the day-by-day bars open in one click. (3) A cost that includes subscription use has a tooltip saying that this use costs nothing extra.
From: costs are small in the hall, plus a meter in the rail on every screen, with day-by-day bars one click away; subscription use is counted at the provider's prices, with a note that it costs nothing extra.

## Layout: one layout per width, vertical scrolling only

| Width           | Layout                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1280px and up   | Rail, sidebar, main column and right dock, side by side.                                                                                                     |
| 768px to 1279px | Rail, sidebar and main column. The dock's tabs stay on the right edge, and an open view slides over the main column.                                         |
| under 768px     | One place at a time, like a messaging app: the top bar, then the hall as a list of rooms, or one room full screen. A dock view opens as a full-screen sheet. |

The design system's README holds this rule for every app, under "Rhythm and layout": scrolling is vertical only, so long code, paths and tables wrap (`white-space: pre-wrap`, `overflow-wrap: anywhere`) or reflow into rows.
Test: at 360px, 768px, 1280px and 1920px, `document.documentElement.scrollWidth <= innerWidth`, and no element has `overflow-x: auto | scroll` with content wider than itself. The design system's `sideways` measure checks it in Wica's browser check.
From: "Scrolling: vertical only, never horizontal scrollbars; one layout per width."

The design system's README holds this rule for every app, under "Focus and states": every click target is at least 44 by 44 CSS pixels, icon buttons included.
Test: measure every interactive element's box, and one under 44 by 44 fails. The design system's `targets` measure checks it in Wica's browser check.
From: the owner uses a mouse and a phone with a motor disability.

## The right dock: vertical tabs, closed by default

The dock works like the side bar of a code editor, with a column of icon tabs on the outer right edge, always visible on desktop, and beside it one view at a time. Clicking a tab opens its view, and clicking the open tab closes it. Every room opens with the dock closed, showing only its tabs. When the person clicks a tab, the dock opens on the view they used last.

The tabs, in this order: what the Wicamarade did (every step and every toast of this room, with times), texts it wrote, machines it reaches, and the conversation as Markdown (to copy or download).

Tests: (1) Open any room, and no view of the dock is open. (2) Open each view and pick any piece of its content. If that content is also visible in the main column, it fails. (3) Count the views open at once, and more than one fails. (4) Open a view, leave the room, come back and click a tab. If the dock opens on another view than the last one used, it fails.
From: "the right panel duplicated things and showed them inline; instead, like an editor, with vertical tabs, each opening one view"; the dock starts closed in every room and opens on the last view used.

## The live line, and tools as icons

While a Wicamarade works, its crab narrates in one line at the end of the stream what it does now, in a sentence of daily life ("Searching Notion for your greenhouse receipts…"), with the crab moving and a Stop button. The same sentence shows under its name in the sidebar. When the work ends, the line goes away and the tools it used collapse into icons under the reply: one icon per kind of tool, with a count when there is more than one, and in the tooltip what it did. The full calls are in the dock's "What it did".

Tests: (1) While a Wicamarade works, count the lines in the stream that describe its current work, which must be exactly one. (2) On a finished reply, no tool's name, input or output is visible without a click.
From: "tool calls: the crab narrates in one live line while working, which collapses into icons when done."

## Shown or hidden

The design system's README holds this rule for every app of the association: what is useful only sometimes is an icon alone, with its details on hover, focus or click. Wica applies it as follows.

- Statistics, reasoning, identifiers, model and token details, tool inputs and outputs, and advanced settings are all useful only sometimes.
- Reasoning is an icon on the reply that unfolds it on click. The reply's details (model, thinking level, time, tokens, cost) are behind an info icon ([ADR 0033](../../../docs/adr/0033-cache-kept-unless-the-person-rewrites.md)).
- The composer's model and thinking level sit behind one icon, whose tooltip names the current choice.
- The composer offers no one-tap reply chips, on any screen size.
- Everything behind a hover is also reachable by click or tap and by keyboard focus. Every icon alone has an accessible name and a tooltip with the same words. How a tooltip shows, hides and stays on the screen is the design system's rule, and its IconButton and Tip draw it.

Tests: (1) For each piece of information, ask "does the person need this on most visits to this screen to understand or act?" If not and it is shown in full, it fails. (2) On a finished reply, reasoning is folded. (3) Without a mouse, every tooltip's content can be reached. (4) The composer shows no model name, no thinking level and no reply chip outside the icon's tooltip and menu.
From: "information useful only sometimes (stats, reasoning, ids, advanced settings) is an icon alone, details on hover or click"; "reasoning: an icon that unfolds it on click"; the model and thinking level sit behind one icon; no one-tap reply chips at all.

## Toasts, unless the person must act

The design system's README holds this rule for every app of the association: passing messages are toasts, and blocking ones stay on screen. In Wica, a message the person can ignore is a toast, for example a confirmation, an error Wica recovers from by itself or a system notice. A message the person must act on stays where they act and is then the focal point, as a sheet in the stream, a sheet at the top of the broken settings section, or an entry in the hall.

- A toast never covers anything, because it lives in a reserved slot of the room's wall (on the phone, under the room's name). One shows at a time, with a count of the others ("+1").
- A toast is one sentence, an icon and a close button. Ink informs, and red-soft warns.
- A toast stays 6 seconds, and longer while it is hovered or focused, so that a slow reader or a keyboard user can finish it.
- Every toast of a room is also written in the dock's "What it did", so nothing is lost when it leaves.

Tests: (1) For each message, ask "can the person go on without acting on this?" A yes on a message that is not a toast fails, and so does a no on a toast. (2) With a toast shown, any interactive element whose box intersects the toast's box fails. (3) Every toast has its entry in "What it did". (4) Hover or focus a toast for 10 seconds, and it must still be there.
From: "errors and system messages: toasts, except when the person cannot go on without acting"; in version 1 a toast covered the buttons of a permission request; toasts stay 6 seconds, longer while hovered or focused.

## Technical settings: explained at setup, then out of the way

Technical settings (models, keys, Connectors, machines, limits) are explained once, during setup. They then live in the Settings room, reached from the rail and grouped by who they act for ([ADR 0026](../../../docs/adr/0026-interface-structure.md)).

- Each section opens with one sentence saying what the thing is for the person, in daily words.
- A section with nothing in it opens its one action rather than folding it away: a person who has just arrived has nothing to guess at. A fold holds what only some people need, never the next step. The design system's README holds this rule for every app, under "Shown or hidden".
- A problem in a section is its focal point, shown as a sheet at its top saying what broke and the one action that fixes it.
- What only some people need sits in an "Advanced" fold at the end of the section.

Tests: (1) On the hall and in any room, no control sets a model, a key, a Connector, a machine or a limit, except the composer's model icon and the drag or click that gives a tool to a Wicamarade. (2) Each section's first paragraph contains none of the words listed under "Words".
From: "technical settings are explained clearly during setup, then hidden in settings; daily use is getting things done and talking to the Wicamarade."

## The house crab: mute, and only where it helps

The house crab is Wica's own crab, a relaxed jazzman with dark glasses, content, mute and not deaf. It is drawn by `packages/crab` with the house option.

It appears in four places: setup, empty rooms, errors that block, and next to an element of the interface when the person asks what that element is. It never speaks, so no speech bubble and no quoted sentence is ever given to it. It holds its text up on a paper card instead.

Setup is full screen, without rail or sidebar, in three steps: connect a model, connect tools, meet the first Wicamarade. Each step can be skipped and found again in Settings. On each step the house crab walks over the screen holding up the step's text on its card, which is the focal point. The choices of the step, for example the tools to connect, are pieces of paper laid around it, the progress is three stones, and the only red button is "Next". After the third step, the person enters the room of their first Wicamarade, which explains itself.

Tests: (1) On a setup step, the card the crab holds is the focal point by the focal point test. (2) Search the screen for a bubble or a quotation attributed to the house crab, and any hit fails. (3) Setup shows no rail and no sidebar. (4) If the house crab shows anywhere other than the four places above, it fails.
From: "onboarding: full screen, with the house crab moving over the screen and holding up its text on a paper card it holds, not a speech bubble"; the crab is "mute, a relaxed jazzman, content, not deaf"; it appears in setup, empty rooms, blocking errors, and to explain an element when the person asks.

## The Wicamarades' crabs and their presence

Each Wicamarade is shown by its own crab, drawn from its id in the inks of the design system, so the same Wicamarade always has the same crab. A presence dot next to the crab says what the Wicamarade is doing, and its shape changes with the state so that colour is never alone, as the design system requires.

- Working is a filled round ochre dot that breathes.
- Waiting for the person is a red triangle pointing up.
- Stopped is a short muted bar.
- Idle shows no dot.
- None of these shapes is one of the design system's status glyphs `■ ✕ ○`, which mean admitted, refused and pending, so a glyph keeps one meaning on every screen.
- The state's word is in the tooltip and the accessible name.

Tests: (1) Every Wicamarade shown in the sidebar, the hall or a room has its crab. (2) Every presence dot has an accessible name. (3) In greyscale, each state can still be told apart by its shape.
From: "left sidebar: Wicamarades first with their crab avatar, a presence dot next to the crab"; the dot changes shape with the state.

## Words

- An agent is a **Wicamarade** (plural Wicamarades) in every text the person reads. A sub-agent is a **Wichild** (plural Wichilds), folded under the Wicamarade that started it. A conversation without a Wicamarade is a **quick question**.
- Words such as agent, sub-agent, harness, journal, session, token, environment, MCP or tool call never appear in the interface. Where the person must deal with the thing, use the word of daily life: a machine, a tool, a model, a key. A Connector keeps its name only in Settings.
- Texts are in English, plain, and say what the person can do and what will happen, never how Wica works ([ADR 0026](../../../docs/adr/0026-interface-structure.md)).

Test: search the interface strings for those words, and every hit outside Settings fails. This belongs in a check over the strings.
From: "agents are called Wicamarades in the interface"; sub-agents are called Wichilds.

## A sentence is not an aside

The design system sets its italic serif for a few words at most: a label, a credit, a state. A sentence that explains, such as a field's hint, an empty list, what a fold holds or what a Connector does, is set in the plain reading face at the ink of the page, because it carries what the person needs to understand the screen. The design system's README holds this rule for every app, under "Type".

Test: find every italic serif in a screenshot and count its words. More than a few, or ending in a full stop, fails.
From: the hints and empty states were set in grey italic, which reads as a placeholder or as disabled text, and the reviews called the easiest-to-miss text the one that does the explaining.

## Icons

The design system's README holds this rule: icons come from the organisation's [wic-icons](https://github.com/Workers-Intelligence-Commons/wic-icons) repository, recut as cut paper in one ink, like the logos. In Wica, an icon takes `currentColor`, so its ink is always one of the design system's, with no outline and no second colour. Sizes are 16, 20 or 24 pixels. The icons are part of Wica's build, and nothing loads from a CDN.

Tests: (1) Every icon in the code comes from wic-icons. (2) No icon has a `fill` or `stroke` other than `currentColor`. (3) The built app requests no icon from another origin.
From: all icons are recut to look like cut paper, like the logos, and the set lives in its own repository of the organisation, wic-icons.

## Theme

The theme follows the system, with a manual choice in Settings (Appearance) only, so that the control lives in one layer. Both themes come from the design system's tokens, and nothing in Wica picks a colour outside them.

Tests: (1) With no choice made, switching the system's theme switches Wica's. (2) Grep Wica's styles for hexadecimal colours, and any hit fails.
From: "theme follows the system, with a manual choice in settings."

## Where a component lives

- A component any app of the association could use goes into the design system, in its own commit in the design system's repository, with its rules in the design system's README, its usage on its props, and tests. Wica receives it through an update of the submodule. Examples: a tooltip, an icon button, a toast slot, an avatar with presence, an unread count, a live line, a folded reasoning block, a row of tool icons, a dock with vertical tabs, a focal sheet.
- A component that only makes sense in Wica stays in `apps/web`, built from design system components and tokens only, never with its own colours, fonts or shapes. Examples: the rail of organisations, the Wicamarade rows, the hall and its doors, a room's wall, the cost meter, the setup stage.
- The crab, the house crab included, lives in the Wica package `packages/crab`, because it belongs to Wica.

Test for a new component: "Would it make sense in another app of the association, without Wica's words?" Yes means the design system, and no means Wica.
From: the owner's split: components useful to any app go into the design system with their own commit, those specific to Wica stay in Wica.
