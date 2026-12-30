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

- **The hall (Home)** shows first what waits for the person, as a closed pile (see "What waits is a pile of stories"). When nothing waits, or once the person puts the pile off, it has one door per Wicamarade of the current organisation, each in the Wicamarade's ink with its crab. A door whose Wicamarade waits for the person is bigger and in front, with the request pinned beside it. A door for a new Wicamarade closes the row, and opens the room where it is made (see "A new Wicamarade is a white crab until the person says yes").
- **A room** has a wall at the top: the Wicamarade's name in cut lettering, its crab standing on a cut bar of its ink, a way back to the hall, the toast slot and the room's search. Under the wall come the conversation, then the composer.
- **The wall holds what the person does on most visits, and nothing else.** What a room offers only sometimes, such as giving a tool, renaming, pausing the Wicamarade or putting it in the trash, waits in one menu of words behind the three dots; the trash stands last there, after a rule, in red-ink, so that a hand aiming at another row cannot reach it. A row of bare icons leaves the person guessing, and on a phone there is no hover to ask. The design system's README holds this rule for every app, under "Shown or hidden", and its Menu draws the menu.
- **What arranges the list of rooms is one row of that menu**, "Tidy" in English and "Ranger" in French, at every width. It opens favorites, folder and hiding in the place of the menu's rows, under a row that leads back. The trash stays last in the menu, after its rule, and never in what "Tidy" opens.
- **A paper calendar hangs on the wall** of a Wicamarade that has something planned, or watches for something, beside its name, and only then. It is an object of the room, drawn as cut paper, and says when the Wicamarade wakes next in the words a person uses, such as "tomorrow, 8:00". One click opens everything the Wicamarade planned: when, to do what, and whether it repeats. Each line has a button to postpone it, with ready moments to click, and one to stop it, and what was stopped is put back in one click. Postponing one time of what repeats moves that one alone, no later than the next. What the Wicamarade watches for with a script is in the same list, after what has a date: what it watches for, how often it looks, when it last looked and what it answered, whether it waits for the person, with the way to answer, and the same buttons to stop it and put it back. The paper never shows when a script looks next, because most looks wake nobody; with nothing else planned it shows an eye instead of a day. Someone who may only read the room sees what is planned and is offered no change.
- **The sheet of a long errand hangs beside the calendar**, once a Wicamarade or the person wrote a first step, and only then ([ADR 0102](../../../docs/adr/0102-a-long-errand-has-a-sheet-on-the-wall-of-its-room.md)). The paper says how many steps are done. One click opens the steps, in order: each has its name and a box to tick, and what it holds more, such as a description or a thing of the shelf, opens under it. The person ticks, adds, changes and takes off a step there, and brings back what they took off in one click. A step that waits for the person is a story, with one button to say that it is done and a field to say something else.
- **A Wicamarade's crab can be dressed and its room decorated**, by the person and by the Wicamarade itself ([ADR 0108](../../../docs/adr/0108-a-wicamarade-has-a-look-that-it-and-its-person-change.md)). The menu of the room opens one window for both. Each choice there is one press, and shows at once: to put an object somewhere, the person presses the place, then the object. The window says who made the last change and when, with one button to undo it and one to put it all back. On the wall, the name and the papers keep the room they need, and an object that does not fit whole beside them is left out. On a painted wall the name takes the colour made for that ink, and everything else that is read or pressed stands on paper. Objects are drawn like the crab, in the inks, and none of them moves or takes a press.
- **Moving** into a room plays the door every time. The room opens like a door from the side it was entered, in under 500 ms, and the crab walks in. Under `prefers-reduced-motion` the room simply appears.

- **The search leads to the message**, not to its room ([ADR 0099](../../../docs/adr/0099-the-search-reads-what-was-said-and-opens-it.md)). A result says the room, who wrote it, when, and the words around those looked for. A press opens the room with that message whole in sight, a strip of ochre beside it and its words marked, and gives it the focus. The work or the earlier conversation that hides it opens by itself, and nothing brings the person back to the end.

Test: from any screen, the person can say which place they are in and how to get back to the hall by reading the screen alone, because it shows either a wall with a name and a way back, or the hall itself. A screen with no wall that is neither the hall nor setup fails. On a room's wall, count the icons that are not the way back, the search or the dock: more than the button of the menu fails. The paper calendar is not one of them, and fails when it hangs in a room where nothing is planned or watched for, or when what fires, is added or is stopped while it is looked at does not show by itself. Open the menu of a room: a row about favorites, a folder or hiding beside "Tidy" fails, and so does a "Tidy" that cannot be opened and left with the keyboard alone. Decorate a room with an image and five objects, then paint its wall in each ink, in both themes and at 360 px: it fails when a word or a button lost contrast, moved or is covered, or when an object shows cut.
From: "the goal is playful, a sandbox: an environment you move through, I go into this room, I do this there"; the owner chose rooms as places, and the door plays on every entry. The wall was five bare icons with the trash among the everyday ones, and a phone has no hover to ask what they do. Favorites, folder and hiding went under one row because the menu had grown to eleven. Of the calendar on the wall: "it will be cute".

## What waits is a pile of stories

As soon as one thing waits for the person, the middle of the hall holds only a closed pile and the crabs of the Wicamarades that have something to say. A story is one thing that waits: a Wicamarade that stopped, a request, a channel held back, a request of a program the person connected, or what one Wicamarade chose to tell them and they have not read.

- **What makes a story** is what woke the Wicamarade, never how long it worked or what it wrote. What it says after the person did something, in its room, a story, a channel or on another device, is a reply: it counts as unread beside the room and makes no story. What it says after something else woke it, for example a timer, the end of work it had left running or another Wicamarade, makes one, also in a channel, even when it was said before any device was open. That story shows everything it said to the person in that turn, each part as visible as the others. A turn the person starts again after a failure goes on with what had woken it, so what a timer began still makes a story. A notification makes one whoever started the turn, and only one with the words around it. A question or a permission always makes one. The replies of a channel are counted beside it, as those of a Wicamarade are beside its room.
- **The pile** says how many stories there are and how many need an answer, and one red button opens them. It says nothing of what a story holds. "Later" gives the whole hall back until the next visit. A person in the field of the quick question keeps it, even before its first word, because a dictation starts in an empty field: the hall says that something waits, and the pile comes once they leave the field. A focus that the page put in that field by itself does not count: the pile comes.
- **The stories** cover the whole screen, one at a time. Each has its own answers and a field to answer in the person's words, except where no words can be read: a program, and a room the person only reads. An answer leads to the next story, and one that fails is told in the story, with the person's words kept. A story never moves on under words not sent yet. What the person begins in a story, words or a form, stays in that story and is there when they come back, even when the next story is from the same channel or the same Wicamarade. When the story is gone, because its news was read or it was answered elsewhere, those words go to the field of its room, after what is there, and a toast says so. In a message that comments on a passage of a text, they stand before the passage, because they are not about it. A field open in several tabs holds the same words in all of them: what is typed in one shows in the others, and never erases what they hold. A form is kept, also once the stories are closed, as long as its request waits. A secret typed in one is kept in the page's memory only.
- **A press meant for what was on the screen never acts on what has just replaced it.** When the pile, a story or the hall takes the place of something else, its buttons take no press for a moment, from the mouse, a finger or the keyboard, and are paler until they do. A press that comes too soon makes that moment a little longer, up to a limit, so that no button stays dead. A field takes words at once.
- **News** is read once its story stayed in front of the person for a moment. The person is in front of a device that they moved, pressed or typed on in the last minute, and what it showed meanwhile is read at their next sign: a room left open on a screen nobody looks at marks nothing as seen. A story seen on one device is seen on every device of the same account, without a reload ([ADR 0075](../../../docs/adr/0075-what-a-person-has-seen-is-kept-by-account.md)), and only for that person. A question stays until it is answered.
- **The crabs** are bodies the person plays with. They want the place nearest to the pile, push each other, fall over and get up. The person catches one, carries it and throws it with the speed of their hand. A click on a crab opens its story.
- **Play never costs an action.** A hand that slips a little still clicks. A crab under the pointer or the focus stands still. No crab ever stands over the pile's buttons. Everything the crabs do for the person is one plain click or one key away.
- **The movement stops** when nobody sees it. For a person who asked for reduced motion no crab moves by itself, and one they carry stays where they put it.

Tests: (1) With one question and one answer unread, the hall holds the pile and two crabs, and no word of either. (2) Answer each story, once with a button and once in words: the hall is then empty, and still is after the reply comes. (3) Press a crab, move the pointer 10 pixels and let go: its story opens. (4) Throw each crab at "Later", then click it: the click is never lost. (5) With reduced motion, two screenshots taken a few seconds apart are the same. (6) On a phone, a finger that starts beside the crabs scrolls the page. (7) Double-click "Open them", a crab, "Later", an answer and "Next", and hold Enter on each: only the first press does something. (8) Begin a sentence in one story, go to the next and come back: the sentence is in the first one only. (9) In a window 400 pixels high, the question is read whole. (10) Read a story on the computer with Home open on the phone: it leaves the phone's pile by itself, and a question seen but not answered stays. (11) Write to one Wicamarade from its room, go back Home, and have a timer wake another: only the second makes a story. (12) Begin words under a news, stay a moment and close: they are in the field of its room, after what was there. (13) Finish the last story with the keyboard, then have a timer wake a Wicamarade: the pile comes. (14) Leave a room open and touch nothing for more than a minute, then have a timer wake its Wicamarade: the phone still shows the story, until the pointer moves on the computer. (15) Write to two Wicamarades of a channel and leave it: its row counts two unread, on the phone too.
From: "nickel", of the hall with the closed pile, after the owner found a first story already open on Home strange; when there are stories, Home shows only them, and the crabs jostle for attention. Then: "I'd like a physics engine, and logic for the models. They fight, you can catch them, throw them and all. Really so that you can play with the interface." The owner has a motor disability, so a slip of the hand must never throw, and an unwanted second press must neither answer nor skip anything: in a trial, a double click on "Open it" pressed "Always allow" in the story that opened. A story seen somewhere is seen everywhere, for the same account. Of what makes a story, the owner said that a reply to something the person did is a reply and makes none, and that a Wicamarade that chooses by itself to speak to the person makes one.

## Play, not a display

The interface is playful, so crabs move and pieces of paper are pasted, tilted, picked up and put down. It is never a grid of boxes that shows everything it knows. Play never slows a common action and never hides where to act.

- Things a person handles, for example a request, a card of setup or a door, are pieces of paper with the design system's cut edges, never a regular grid of identical rectangles. The paper scrap behind them may tilt by `tilt-1` or `tilt-2`, while the text on it stays level, because the design system never turns text beyond `tilt-1`, and only on a badge of one or two words.
- A screen shows what the person came to do and what they can do next. What Wica knows besides goes behind an icon, a tab or a fold (see "Shown or hidden").
- A crab moves only to say something true: it walks in when its room opens, gestures with what its Wicamarade does (see "The Wicamarades' crabs and their presence"), and is still otherwise. The crabs around the pile of the hall are the exception: they move because their Wicamarades want to be seen, and the person plays with them (see "What waits is a pile of stories"). No gesture moves for a person who asked for reduced motion.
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

1. **The rail** (far left on desktop, the top bar on the phone) holds everything global: Home with the count of what waits, the organisations, the person's contacts (on the phone, in their menu), search across everything, the month's cost as a small meter, Settings, and the person's menu (profile, sign out).
2. **The sidebar** holds only the rooms of the current organisation: its Wicamarades, the quick questions, and under the list, quietly and always in sight however long the list is, two rows: "New…", which opens a menu of a Wicamarade, a channel, a Wiconseil and a folder, and "Quick question".
3. **The main column** is the room the person is in.
4. **The right dock** is the back room of a Wicamarade's room. The hall and Settings have no dock.

Test for each control: "Does it act on the room I am in?" Then it is in the room or its dock. "On this organisation's list of rooms?" Then it is in the sidebar. "On everything, or on me?" Then it is in the rail. A control found in a deeper layer than its answer fails, and so does a global control that appears in two layers.
From: "Settings and everything global go to the outermost layer, not inside the sidebar; strip the sidebar to what belongs to the current room"; the hall and Settings have no dock.

## Costs: a meter everywhere, one page one click away

The person sees what Wica costs without looking for it ([ADR 0088](../../../docs/adr/0088-each-spending-is-a-row-and-a-limit-holds-for-one-key.md)). The rail's meter shows the money really spent this month on every screen that has a rail, and the hall shows it too, small. One click on either opens the page of spending.

- **At the top**, the money really spent this month. Under it, the days as bars, in dollars or in tokens, over the period the person chooses, then one card for each key: its provider, what it cost, and the credit left where the provider tells it. A press on a card shows its models, what it was used for and the units, and keeps its days alone in the chart.
- **A subscription is never money.** It stays apart from the total, and its card says "Included in the subscription". Its days are shown in tokens.
- **What nobody knows the price of says so**, and is never shown as zero, on the meter either. Whoever the key belongs to gives the price from its card.
- **The chart is read without a mouse.** One bar is always chosen and said whole above the bars, a finger, the pointer or the arrows choose another, and the same numbers are one press away as a list. Where days would be too thin, a bar is a week, and the chart says so.
- **Whose keys** is a choice at the top for a person in an organization or who administers this Wica. An administrator reads how much each person spent, never for which conversation.

A bank lends credit on a key, never the key ([ADR 0089](../../../docs/adr/0089-a-bank-lends-credit-on-a-key-never-the-key.md)). The banks are at the end of that page.

- **The meter never puts a bar beside an amount it does not measure.** Someone who spends nothing of their own, because a bank or this Wica pays, reads what is left for them.
- **When a bank is empty**, the work stops where it is and says why and who was asked, by name. Resuming is then never the main button, because it adds no credit. When a bank is closed, the main button opens the choice of what pays instead. Its owner finds the request among what waits for them, and one press adds the credit; the work goes on by itself.
- **Where a person shares a Wicamarade**, they choose what pays for what others ask: their own access or one of their banks.
- **Whoever came by the link of a bank** has the whole frame, less what needs an account. One line on every page says who pays, how much is left, and offers the account that keeps what they made. Where they would sign in to an account they already have, the page says that the conversations shared with them follow and that their Wicamarades do not, and offers the new account first.

Tests: (1) On every screen with a rail, the meter is visible, and one click on it, or on the hall's, opens the page. (2) Use a subscription alone for a month. If the meter, the total or a bar in dollars shows an amount, it fails. (3) Use a model without a price. If "$0.00" stands for it anywhere, it fails. (4) With the keyboard alone, read what was spent on a day of last month. (5) With thirty keys and a year of days, at 360 pixels, nothing scrolls sideways and the total stays the first thing seen. (6) Empty a bank while someone works with it, then add credit from the hall. If it takes more than one press once the request is open, or if they have to write again, it fails. (7) Look for the key of a bank, or for a word somebody wrote, in anything the page shows. If either is there, it fails.
From: costs are small in the hall, plus a meter in the rail on every screen; then the owner chose a whole page that the two meters open, the money really spent, in dollars or in tokens, one card for each key, and a subscription apart from the total; and the bank, "a credit" that people or a link may spend, whose key never leaves Wica.

## Layout: one layout per width, vertical scrolling only

| Width            | Layout                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1280px and up    | Rail, sidebar, main column and right dock, side by side.                                                                                                                                               |
| 1024px to 1279px | Rail, sidebar and main column. The dock's tabs stay on the right edge, and an open view slides over the main column.                                                                                   |
| 768px to 1023px  | The same, with the sidebar folded into a narrow column: each room is its crab over its name, so that a conversation keeps the width it is read at. The quick questions are in the hall and the search. |
| under 768px      | One place at a time, like a messaging app: the top bar, then the hall as a list of rooms, or one room full screen. A dock view opens as a full-screen sheet.                                           |

The design system's README holds this rule for every app, under "Rhythm and layout": scrolling is vertical only, so long code, paths and tables wrap (`white-space: pre-wrap`, `overflow-wrap: anywhere`) or reflow into rows.
Test: at 360px, 768px, 1280px and 1920px, `document.documentElement.scrollWidth <= innerWidth`, and no element has `overflow-x: auto | scroll` with content wider than itself. The design system's `sideways` measure checks it in Wica's browser check.
From: "Scrolling: vertical only, never horizontal scrollbars; one layout per width."

The design system's README holds this rule for every app, under "Focus and states": every click target is at least 44 by 44 CSS pixels, icon buttons included.
Test: measure every interactive element's box, and one under 44 by 44 fails. The design system's `targets` measure checks it in Wica's browser check.
From: the owner uses a mouse and a phone with a motor disability.

## The right dock: vertical tabs, closed by default

The dock works like the side bar of a code editor, with a column of tabs on the outer right edge, each an icon with one word under it, always visible on desktop, and beside it one view at a time. Clicking a tab opens its view, and clicking the open tab closes it. Every room opens with the dock closed, showing only its tabs. When the person clicks a tab, the dock opens on the view they used last.

The tabs, in this order: the shelf with how many things it holds, the notices (every toast of this room, with its time), the notes it keeps, machines it reaches, and the transcript, the whole conversation as Markdown (to read, copy or download). The whole conversation holds everything its journal records, in the order it happened and never shortened, the parts the room folds or leaves out included, so it is the one view that repeats what the main column shows.

Tests: (1) Open any room, and no view of the dock is open. (2) Open each view and pick any piece of its content. If that content is also visible in the main column, it fails, except in the whole conversation. (3) Count the views open at once, and more than one fails. (4) Open a view, leave the room, come back and click a tab. If the dock opens on another view than the last one used, it fails.
From: "the right panel duplicated things and showed them inline; instead, like an editor, with vertical tabs, each opening one view"; the dock starts closed in every room and opens on the last view used; the conversation's view must show "really the whole conversation", as if the JSON were dumped in a readable format.

## The shelf: what the room keeps, as real objects

Each room has one shelf, in its dock, for everything worth keeping: texts, pages and files together ([ADR 0073](../../../docs/adr/0073-each-room-has-a-shelf.md)). The notes a Wicamarade keeps for itself are in another tab, whose first sentence says so.

- **Each kind is an object, never a row with an icon.** A text is on a clipboard, a kept page is a sheet held by a pin, a file is a sheet held by a paper clip, and a folder is a cardboard folder with a label, which opens in place and lets its papers show. They are cut paper, drawn by `packages/crab` in the inks of the design system, and the lines on a text's sheet are as many and as long as its own.
- **Its place is the side of the room, never its wall**, which holds what the person does on most visits.
- **An open thing stands beside the conversation**, so that the person can speak of it and see it change. From 1280px it is a column beside it. Under that it lies over the top of the room, and the end of the conversation and its composer stay in reach under it. While the person writes in it on a phone, it takes the whole screen.
- **A text is corrected where it is read.** A click on a piece writes in that piece, and a click on a box ticks it. There is no mode to enter and no button to save.
- **What another changed is marked**, with who did it, until the person says they saw it. Nothing they are writing moves.
- **A passage is commented in one press**, on the button beside each paragraph, in a place of its own so that nothing moves when it shows. Without a mouse it always shows. Its name says how the paragraph begins, so that a screen reader tells the buttons apart. The passage goes in the message as a small piece of paper, over the field, with the cursor in the field, and pressing it later leads back to the passage. On a phone and a tablet the text keeps the top of the screen and the message is written under it.
- **A page is kept in one click from its own edge**, and the same place then opens it. What a Wicamarade wrote on the shelf shows under its work, as its object, and opens in one click.
- **An empty shelf takes no attention**: its tab has no number, and one sentence says what goes there. From eight things on, a field finds one by its name or any of its words.
- **Putting things together** takes picking them then a folder, and dragging one onto a folder does the same.
- **What is taken off** offers to come back in the toast, and stays in a fold at the end of the shelf. Only there can it be erased, in two clicks. A text that someone else takes off or erases while it is open says so where it is read, with the way to keep it.

Tests: `apps/web/test/browser/shelf.browser.ts` opens the shelf at 360, 768, 1280 and 1920 pixels. (1) Have a Wicamarade change a text while the person writes in another paragraph. If a word of either is missing, or nothing says who changed what, it fails. (2) Cut the network while writing, reload, and open the text again. If what was typed is gone, it fails. (3) With a thing open at any width, the composer can be reached without closing it, unless the person is writing in the thing. (4) Do every action with the keyboard alone. (5) Put thirty things on the shelf and find one by two of its words. (6) Press a paragraph and an object while the mouse slides by 14 pixels. If either does not open, it fails. (7) Keep the pointer on a button while a reply ends, and on a paragraph while a Wicamarade changes the one above. If it moves, it fails. (8) Undo a change made far above. If the place that changes is not on the screen, it fails. (9) In `comments.browser.ts`, comment on the second of two paragraphs that say the same thing. If the first one changes, or marks or an identifier show in the message, it fails.
From: "real objects, so that it feels alive": folders, "the things that hold papers on a cardboard plate", pins; one shelf for each room, for everything, on the side and not on the wall; the Wicamarade writes Markdown texts there and the person corrects them directly in place.

## The whole conversation, in the order it happened

The person sees their whole conversation in the order it happened, reasoning included, and opens it at the level they want. A turn is what started it, such as a message, then the work, then the answer, beside the crab of the Wicamarade. The answer is the last thing the Wicamarade says; what it said on the way is a step of the work.

- **Closed**, the work is one line: how long it took, what it did and how many steps failed, such as "Worked for 2 min, 4 searches, 1 note written, 1 step failed". A failure therefore shows without opening anything.
- **Open**, each step is at its place. Each thought and each tool opens on its own, down to what was sent and received. A step says in a sentence of daily life what it did, and a tool Wica does not know is named as it is, never guessed at. What was sent and received is said for someone who has never seen code: a line for each thing, each field under its name in words, a date as a date, and the words "The end of it is missing" when it was cut. The exact text stays one step deeper, behind a button.
- **A secret** Wica knows, one it stores or a field a tool declares secret, that a call sent or received shows as "hidden by Wica", wherever a call shows: its step, its closed line, the note after an edit, the whole conversation, and a request that waits. The server hides it before anything leaves it, so no browser receives it. The one exception is the request the person has to judge, which has a button that fetches it whole, on their asking.
- **While it works**, the line says what it does now, with a Stop button that stays in sight, and the same sentence shows under its name in the sidebar. Steps appear one by one. A thought is written in front of the person, then folds when the next step begins. The whole folds when the answer comes, unless the person opened or read something in it.
- **What the person opened, closed or is reading** stays as they left it, whatever the work does next. Opening a step keeps the work open around it. A person who scrolled away from the end of the conversation while the work goes on is reading it, and what they see of it stays open. What nobody opened or read folds as approved.
- **A request that waits for the person**, a question or an approval, stands after the work and never in a fold. Once answered, it becomes a step. When it is out of sight, at any width and any scroll position, a line under the conversation says that the Wicamarade waits and one press leads to it.
- **Several calls asked for at once** run one after another: the line, the steps and the crab say that only the one that runs runs, and that the others wait their turn. A stop by the person is said as a stop, never as a failure.
- **A reply the person stopped** stays where it was written, with what the Wicamarade had written and thought, and says under it who stopped it, such as "Stopped by you" ([ADR 0060](../../../docs/adr/0060-a-conversation-shows-what-happened-in-the-order-it-happened.md)). The work line says "Stopped", and a stop is never drawn as a failure.
- A turn with no tool and no reasoning shows only the message and the answer.
- The order and the times come from what Wica stored, so a reload, another device or a new connection shows the same conversation. A duration that was not measured is not shown. The time the person took to answer is not counted as work.
- The crab replaces the written name, and nothing says "you", but a screen reader hears who speaks. The name of another Wicamarade or of a program that wrote stays readable.

When a Wicamarade has nothing to do until others answer it, its room says so at the end of the turn: whom it waits for, one line each, with what each one does now or that it waits for the person, and the way into its room. Its row and its door say whom it waits for, never that it rests. What one Wicamarade sends another shows as the task or the question alone, under the name of who sent it; the lines written for the model and the identifiers stay in the whole conversation.

Tests: (1) Open the work of a finished turn, then reload. If a step, its place or a time differs, it fails. (2) On a finished turn the person did not touch, no thought, input or output is visible without a click, and a step that failed is announced. (3) Fold the work while a question waits. If the question goes with it, it fails. (4) Open a step while the work goes on, without touching the line of the work. If it is closed when the answer comes, it fails. (4b) Scroll up from the end while a long work goes on, and let the answer come. If the work in view folds, it fails. (5) Scroll to the last of sixty running steps on a phone. If the Stop button is out of sight, it fails. (6) Have a Wicamarade give a task to another. If its room, its row or its door looks finished while the other works or asks the person something, or if the other's room shows an identifier, it fails. (7) Have a call that holds a secret wait for permission. If the secret is in the page before the person asks for it, or in any step, line, note or text after, it fails. (8) Open a step that received a list. If a bracket, a brace or a quotation mark shows before the exact text is asked for, it fails. (9) Scroll up while a question arrives, at 360 and 1280 pixels. If no single press brings the person to it, it fails. (10) Stop a reply while it is written, then reload, at 360 and 1440 pixels. If what was written is gone, or the reply does not say who stopped it, it fails.
From: the owner found the way messages and turns showed very bad, and asked to see the whole conversation in order, with the reasoning at its place and not behind an icon apart, and several levels to open: all the work, one part of the reasoning, one tool call; closed, the small sentence with the time and what was done stays. Of the mockup with these rules: "it is very good like this".

## Shown or hidden

The design system's README holds this rule for every app of the association: what is useful only sometimes is an icon alone, with its details on hover, focus or click. Wica applies it as follows.

- Statistics, identifiers, model and token details, tool inputs and outputs, and advanced settings are all useful only sometimes.
- Reasoning and tools are steps of the work, folded behind its line (see "The whole conversation, in the order it happened"). The reply's details (model, thinking level, time, tokens, cost) are behind an info icon ([ADR 0033](../../../docs/adr/0033-cache-kept-unless-the-person-rewrites.md)).
- The composer's model button shows the logo of the provider whose credit the call uses, the model's short name and the thinking level in words, for example OpenRouter's logo then "Qwen4 35B · Medium". Choosing in its menu sets the model and thinking level the Wicamarade uses from then on. On a phone the button shows once the person goes to the field, keeps the same words, and wraps under the message field if they do not fit.
- **On a phone, the message field of a room is one row until the person goes to it**: the field, with the microphone at its end, where their access allows dictation. One press on the microphone there dictates, and the button that stops takes its place. The model, the files, the talk out loud, the person's own buttons and Send come when the field is touched or has the focus, and stay while the message holds words, a passage or a file. The row stays open too while something in it waits for the person, such as "Undo" on their own button or a talk under way. It opens and folds between two presses, never under a finger. A tablet and a computer show everything at all times.
- The composer offers no one-tap reply chips, on any screen size.
- **A press that slides is still a press.** A hand may move about twenty pixels between pressing and letting go, on a paragraph as on an object. Words are chosen, or a thing dragged, only clearly beyond that.
- **What can be pressed stays where it is.** A button shows only once its place is final, for example when the reply that brings it has ended, and its room is kept empty until then. What someone else changes, on a shelf or in a text, never moves what the person has under their pointer. A person who takes time between aiming and pressing would otherwise press beside it, or press what slid there.
- Everything behind a hover is also reachable by click or tap and by keyboard focus. Every icon alone has an accessible name and a tooltip with the same words. How a tooltip shows, hides and stays on the screen is the design system's rule, and its IconButton and Tip draw it.

Tests: (1) For each piece of information, ask "does the person need this on most visits to this screen to understand or act?" If not and it is shown in full, it fails. (2) On a finished reply, reasoning is folded. (3) Without a mouse, every tooltip's content can be reached. (4) Without hovering, the composer shows the provider's logo, the model's name and the thinking level, and no reply chip; on a phone, once the field has the focus. (5) At 360 x 640, open a room and touch nothing: a field taller than one row fails, and so does a microphone that is out of sight or needs two presses. Then put the focus in the field: whatever a computer shows there and the phone does not fails.
From: "information useful only sometimes (stats, reasoning, ids, advanced settings) is an icon alone, details on hover or click"; the reasoning then left its icon for its place in the conversation; the model button shows the provider's logo, so the person knows whose credit a reply uses, with the model and the thinking level, and choosing there sets the Wicamarade's model; no one-tap reply chips at all; the owner asked for one row with the microphone always there, because the field hid the last answer on a phone.

## The person's own buttons

A request the person sends often is a button of theirs ([ADR 0100](../../../docs/adr/0100-a-button-of-a-person-sends-a-request-of-theirs.md)).

- **One press sends it**, and the button itself becomes "Undo" for a few seconds, in the same place. Nothing leaves before then, so that taking it back leaves nothing done.
- **It is made from a message already sent**, in one press under that message, or by asking a Wicamarade. No form comes first.
- **It stands at the bottom of the message field** in the room it speaks to, never above it, on a phone once the person goes to that field, and on Home when no story waits. A person who has none sees nothing of it.

Tests: `apps/web/test/browser/buttons.browser.ts`. (1) Press twice at once: if two requests leave, or the second press takes the first one back, it fails. (2) Press, then leave the page: if the request is lost, it fails.
From: the owner asked for buttons of their own for frequent requests, with a few seconds to undo, "at the bottom of the message field, not above it", and on Home when there are no stories.

## A photo or a file with a message

A file goes with the words, from the same field ([ADR 0101](../../../docs/adr/0101-a-message-names-the-files-its-person-adds.md)).

- **It comes in one gesture**: the paperclip in the row of the field, a paste, or a drop anywhere on the page. A finger also finds the camera beside the paperclip.
- **It lies over the field until the message is sent**, with its picture or its paper, its name and its size, and one press takes it back. Nobody has received it before then. It can be sent without a word.
- **It stays in its message**, where it opens, and one press puts it on the shelf, then leads to it there.

Test: `apps/web/test/browser/files.browser.ts`. Add three files, take one back and send: if the one taken back is anywhere in Wica, it fails.
From: the owner asked for a photo or a file with a message, by a paperclip, a paste, a drop or the phone's camera, kept in the message and put on the shelf in one click.

## Speaking and listening

The person can dictate a message and have an answer read aloud, where someone's key can do it ([ADR 0103](../../../docs/adr/0103-the-voice-has-two-parts-each-paid-like-a-call-to-a-model.md)).

- **A part that nobody pays for shows no button**, and nothing says that it is missing outside Settings.
- **Dictating is one press to begin and one to end**, on the same button in the row of the field. While it records, the time runs beside it, and one more button, or Escape, forgets what was said.
- **What was said comes in the field**, after what is there, with the cursor in it. It never leaves by itself.
- **"Listen" stands under each answer**, and becomes "Stop". One answer is heard at a time, and leaving the room stops it.
- **Talking out loud with a Wicamarade is one press to begin and one to end**, on the same button in the row of the field of its room ([ADR 0106](../../../docs/adr/0106-talking-out-loud-sends-what-is-said-at-each-silence.md)). What the person says leaves once they fall silent, the answer is read aloud, then it listens again. Beside the button, words always say what it does now: it listens, writes down, waits or reads. While it reads, one more button stops the reading and lets the person speak.
- **When it stops by itself, it says why.** However it stops, what was said and did not leave comes in the field.

Test: `apps/web/test/browser/voice.browser.ts`. Dictate after words already written: if one of them is lost, or the message leaves by itself, it fails.
From: the owner dictates most of what they write, and asked for the voice in two separate parts, with the dictated words in the field to correct before sending.

## Several people: one list, and who else is there

What someone shares with the person stands among the person's own things, and each thing shows who else is in it ([ADR 0085](../../../docs/adr/0085-people-find-each-other-by-an-exact-name-and-share-once-both-agree.md), [ADR 0086](../../../docs/adr/0086-in-a-channel-only-an-at-sign-wakes-an-agent.md), [ADR 0087](../../../docs/adr/0087-a-link-is-an-access-of-its-own-and-the-only-way-to-be-a-guest.md)).

- **One single list**, on the side, in the hall and in the search, whoever made the Wicamarade or the channel. No group, no colour and no word sets apart what comes from others.
- **Who else is there** shows on the row, the door and the wall: people by their picture or initials, Wicamarades by small crabs, four at most, then how many more. Someone who has Wica open nods from time to time. On a wall, a face leads to its person.
- **The crab of someone else visits** the door and the row of the person's Wicamarade while the two work together, or when it said something there.
- **Sharing is one window**: a person or a link, one of three levels, and one sentence beside the red button that says what the other one can then read and have done, old conversations, personal notes and YOLO included. The sentence comes before the act, for a link as for a name. With a contact, it takes one press on their face and one on the button.
- **What a level does not allow is not shown.** Someone who only reads finds one line in place of the field, which says who lets them read. A request that waits for someone else says for whom, and has no button.
- **In a channel, the names are buttons under the field**, and one press writes the `@`. A message that wakes nobody says so under it. "Reply" is on every message, in every room, and puts its words in the field as a quote.
- **A guest** sees the conversation they came for, at once and whole, with no form and no way to the rest of Wica. After the first reply, one calm line above the field offers an account.
- **A name nobody has and the name of someone who blocked the person read the same**, and no page says that someone blocked them.
- **A person alone on their Wica** sees none of this, except the button that shares, whose window says why nobody else can come in.

Tests: `apps/web/test/browser/people.browser.ts` plays each of these with people in separate windows. (1) Look at a list that holds a shared Wicamarade: if it can be told apart by anything but the faces, it fails. (2) Read the share window with the levels changed one after the other: if the sentence does not change before the button is pressed, it fails. (3) Go through a room as someone who reads, uses and manages it: a button Wica refuses fails. (4) Close a link while a guest reads: if a word of the conversation is left on their screen, it fails.
From: one list where each card shows who else is in it, wanted "very alive, pleasant"; of the mockup with these parts: "it's too good, it suits me completely". The owner chose the `@` that wakes in every channel, the whole Wicamarade shared, by link as by name, and the names as buttons, because most of what they write is dictated.

## A Wiconseil: one card, and each answer behind a name

A Wiconseil asks several Wicamarades one question, each without the others' answers, then one of them writes a card ([ADR 0107](../../../docs/adr/0107-several-agents-answer-apart-and-one-card-compares-them.md)). It starts from the list of rooms, beside a new channel, and stands in that list with a lightbulb.

- **The card is the one sheet of its room.** Until it is written, that sheet says how many answered, or who writes it.
- **One row for each Wicamarade** says in words what it does: it answers, it waits for the person, it failed, it was stopped. A request is answered in its row. The whole answer opens under its name in one click.
- **"Make the card now" is red only when nobody works and nothing waits for the person.** Until then it is quiet, because the card comes by itself.
- **The card names who wrote it and who is missing.** How they worked is the channel's conversation, behind one button, and the room has no message field.

Tests: (1) Start one with three Wicamarades: the window names who writes the card before it starts. (2) Stop one of them: once the others have answered, the card can be made, and it names the one missing. (3) Open an answer: one click, and the card is still above it.
From: the owner asked for several opinions given apart, then one single card that shows where they agree and where they disagree.

## Toasts, unless the person must act

The design system's README holds this rule for every app of the association: passing messages are toasts, and blocking ones stay on screen. In Wica, a message the person can ignore is a toast, for example a confirmation, an error Wica recovers from by itself or a system notice. A message the person must act on stays where they act and is then the focal point, as a sheet in the stream, a sheet at the top of the broken settings section, or an entry in the hall.

- A toast never covers anything, neither a button nor the room's name, because it lives in a reserved slot of the room's wall (on the phone, under the room's name). With large text, its words are as large as the slot lets them. One shows at a time, with a count of the others ("+1").
- A toast is one sentence, an icon and a close button. Ink informs, and red-soft warns.
- A toast stays 6 seconds, and longer while it is hovered or focused, so that a slow reader or a keyboard user can finish it.
- Every toast of a room is also written in the dock's notices, so nothing is lost when it leaves.

What stopped and what to do about it are one thing, so a failure is one sheet in the stream, with the cause, the next step and its buttons together, the same in the hall and in the room. Its button leads where the person can fix it: an organization's key is in the organization's settings, and someone who does not manage the organization is told whom to ask.

Tests: (1) For each message, ask "can the person go on without acting on this?" A yes on a message that is not a toast fails, and so does a no on a toast. (2) With a toast shown, any interactive element whose box intersects the toast's box fails. (3) Every toast has its entry in the dock's notices. (4) Hover or focus a toast for 10 seconds, and it must still be there.
From: "errors and system messages: toasts, except when the person cannot go on without acting"; in version 1 a toast covered the buttons of a permission request; toasts stay 6 seconds, longer while hovered or focused.

## What every place says when something is missing

A person is never told something false, never left with nothing, and never on a page with no way on. Every place therefore says what it is in each of these states.

- **Out of reach.** One line at the top of every page says that Wica is out of reach, what still works, and that the page catches up by itself. What was shown stays shown. A list that could not be read is never drawn as an empty one, and a room that could not be read is never called missing.
- **Failed.** The place says what happened in the person's words, offers "Try again", and reads again by itself once Wica answers.
- **Ended or refused**, such as a link too old or a page the person may not read: what happened, then one button to the next place to go.
- **A part that fails to draw** shows its plain text, or a page with a way on. The window never goes blank.
- **The focus** never falls back on the page itself. When what held it leaves, it goes to what the person does next: the message field after an answer, the next thing that waits in the hall, the name of the next story, the button that opened a window once it closes, the title of a page just opened. One guard holds this for the whole interface, so a screen moves the focus itself only to a better place.

Tests: (1) Cut the network in the hall, in a room, in a room not opened before and in Settings. If any of them says the person has nothing or that a thing does not exist, or does not come back by itself with the network, it fails. (2) After each action that removes what held the focus, `document.activeElement` is not the body. (3) Every page reached by a link, used twice or too late, has a button that leads on.
From: the fourth review of the interface found the hall offering a first Wicamarade to a person who had fourteen, because the network was cut.

## Technical settings: out of the way

Technical settings (models, keys, Connectors, machines, limits) live in the Settings room, reached from the rail and grouped by who they act for ([ADR 0026](../../../docs/adr/0026-interface-structure.md)).

- Each section opens with one sentence saying what the thing is for the person, in daily words.
- A section with nothing in it opens its one action rather than folding it away: a person who has just arrived has nothing to guess at. A fold holds what only some people need, never the next step. The design system's README holds this rule for every app, under "Shown or hidden".
- A problem in a section is its focal point, shown as a sheet at its top saying what broke and the one action that fixes it.
- What a Wicamarade may do without asking is one line for each service, each machine and everything else, with four answers side by side: As above, No, Ask and YOLO. One press sets one. "As above" says the answer it gives now and where that comes from. The single tools wait in a fold under their line. The first YOLO says what it means and asks once.
- What only some people need sits in an "Advanced" fold at the end of the section.
- The sections of an organization fold under its name when the person is in several, and those of the one shown are open.

Tests: (1) On the hall and in any room, no control sets a model, a key, a Connector, a machine or a limit, except the composer's model button and the drag or click that gives a tool to a Wicamarade. (2) Each section's first paragraph contains none of the words listed under "Words".
From: "daily use is getting things done and talking to the Wicamarade"; technical settings stay in Settings, and setup asks about the person's life instead of explaining them.

## Many of everything

A screen that holds three things must hold thirty, because an organization or a person who stays grows into that.

- What the person always needs stays in place while a list scrolls: the last buttons of the rail, the toast slot, and what acts on the chosen rows of a list.
- A choice among more than seven options is a list that opens, not a row of buttons.
- The beginning of a reply shown outside its room, such as in the hall, is in plain words, without the marks of Markdown.
- A field that takes only some letters turns what is typed into what Wica takes, and says on the field itself what it could not take.

Test: `apps/web/test/browser/many.browser.ts` opens Wica with many organizations, many Wicamarades and long names, and the rule `cut` finds words that run past their box.

## Roles: offer only what Wica will accept

In an organization, what a person may do depends on their role. An action Wica would refuse because of the role is not shown, and where it was the point of the screen, one sentence says why, who can change it and where the person can go instead. Changing one's own role asks first, because the person may not be able to change it back.

Test: go through the hall, a new question and every section of the settings as each role. An offered action that Wica refuses because of the role fails, and so does a refusal that shows nothing.
From: a viewer was offered a question that vanished without a word, and a Wicamarade that Wica refused with a false reason.

## The house crab: it speaks, and only where it helps

The house crab is Wica's own crab, a relaxed jazzman with dark glasses, content. It is drawn by `packages/crab` with the house option.

It appears in four places: setup, empty rooms, errors that block, and next to an element of the interface when the person asks what that element is. When the person asks what something is, the crab explains the very button they touched, beside it and never over it; a button without an explanation of its own is explained by its own words, never by those of the region around it. It speaks: it leads setup and explains the elements of the interface, and its text is shown on a paper card it holds.

Setup is full screen, without rail or sidebar, and it is one conversation that the crab leads ([ADR 0068](../../../docs/adr/0068-wica-itself-leads-setup-in-a-conversation.md)). What the crab says is on a card beside it, and what the person writes shows as in a room. When no model can answer yet, the providers to connect lie under the crab's welcome, in place of the composer: those the person signs in to come first, then those that need a key, then those made for coding. Once a model answers, the composer takes their place and the model goes on by itself. One quiet button ends setup at any moment, and the person can open the conversation again from Settings.

Tests: (1) In setup, the crab's last card is the first shape seen when the screenshot is strongly blurred. (2) Setup shows no rail and no sidebar, and ends in one click at any moment. (3) If the house crab shows anywhere other than the four places above, it fails.
From: "onboarding: full screen, with the house crab moving over the screen and holding up on a paper card it holds, not a speech bubble"; "all of the onboarding should be done in one big conversation" with the crab, whose card stays beside it; the crab is "a relaxed jazzman, content"; the owner refused that it be mute: "it is not mute, it speaks, it is the one that does the onboarding, that explains elements of the interface; text is text"; it appears in setup, empty rooms, blocking errors, and to explain an element when the person asks.

## The Wicamarades' crabs and their presence

Each Wicamarade is shown by its own crab, drawn from its id in the inks of the design system, so the same Wicamarade always has the same crab. A presence dot next to the crab says what the Wicamarade is doing, and its shape changes with the state so that colour is never alone, as the design system requires.

The crab also shows what its Wicamarade does by its own gesture, taken only from what Wica knows at that moment:

- **Working**: it holds a hammer, while it writes its reply or runs a tool that changes something.
- **Thinking**: a claw at its chin, with three bubbles.
- **Reading**: it holds a sheet, while a tool searches or reads.
- **Waiting for the person**: it waves.
- **Done**: content eyes, once its last work ended with an answer.
- **Failed**: a drop of sweat, until the person tries again.
- **Asleep**: closed eyes, while the person has stopped it.
- **At rest**: none of these.

The same Wicamarade shows the same state in every place at once. It keeps its hat, its colours and its decoration in every state, and only what a gesture covers steps aside. The crab of a Wicamarade that goes ahead without asking wears a bandana, in every place that draws it, and a screen reader hears “On YOLO” ([ADR 0084](../../../docs/adr/0084-a-person-answers-no-ask-or-yolo-and-only-a-person-widens-it.md)). Beside an earlier turn, the crab is at rest. At the smallest sizes some gestures look alike, so the presence dot stays:

- Working is a filled round ochre dot that breathes.
- Waiting for the person is a red triangle pointing up.
- On a break, which the person gave it, is a short muted bar.
- Idle shows no dot.
- None of these shapes is one of the design system's status glyphs `■ ✕ ○`, which mean admitted, refused and pending, so a glyph keeps one meaning on every screen.
- The state's word is in the tooltip and the accessible name.

Tests: (1) Every Wicamarade shown in the sidebar, the hall or a room has its crab. (2) Every presence dot has an accessible name. (3) In greyscale, each presence can still be told apart by the shape of its dot. (4) While a Wicamarade asks something, its crab waves in its room, in the list of rooms and in the hall.
From: "left sidebar: Wicamarades first with their crab avatar, a presence dot next to the crab"; the dot changes shape with the state; in place of the words above the messages, the owner asked for small crabs with different states, it works, it waits, it thinks, cute and warm, keeping the generated crabs, each with its accessories and its colours.

## A new Wicamarade is a white crab until the person says yes

"New Wicamarade" opens an empty room with a crab cut from white paper, without name, hat or colour ([ADR 0074](../../../docs/adr/0074-a-person-makes-an-agent-by-talking-with-it-before-it-exists.md)). The person makes it by talking with it, in their own language.

- **It asks one thing at a time**, and the likely answers are buttons under the question, so that a whole conversation can be led by clicking. The message field takes any other answer.
- **It says who it would be on one sheet**: its own words, then its name, which the person can change, then one red button that makes it. "Not quite" refuses, and the crab asks what to change. Who it works for, its tools, its folder and what it knows from the start wait behind "See its details", because the crab already chose them. On every screen, its words and the red button are in sight together. What the person changed on the sheet holds whether they press the button or agree with a sentence, and stays there through a reload or a visit to the hall.
- **The sheet never says less than what will be made.** Until who pays and every tool could be read, its red button waits. It follows a change made in another window, and a yes to what it no longer says makes nothing. When the person may no longer make one for an organization, the room says so in one line that stays, and the sheet works for them.
- **What it asks takes the focus of a person who uses the keyboard.** After a key pressed on an answer, the next question or sheet holds the focus, so its first control is one press of Tab away. Someone who types, dictates or points is left where they are.
- **On yes, the room becomes its own.** The person stays where they are and no door opens. The name takes its place on the wall, and the crab takes its colours from its feet up, then its hat lands. The room can be used from the first moment. Under `prefers-reduced-motion`, the white fades in place and nothing moves.
- **White paper is white in both themes.** It is the one crab without the inks, so nobody takes it for a Wicamarade that exists: it stands in no list, no door and no search.
- **The form stays behind one quiet button**, "Use a form instead". It leads the page only where no model can answer, and the house crab then says what is missing.

Tests: (1) Make a Wicamarade with clicks alone, then with the keyboard alone, then with dictated sentences alone. If one of the three cannot be done, it fails. (2) On a phone 360 pixels wide and 640 high, for someone in an organization, when the sheet arrives, read who it would be and press the red button without scrolling. If either is out of sight, it fails. (3) Leave before the red button, then look in the hall, the list and the search. If anything new shows, it fails; choose "New Wicamarade" again, and the conversation must be where it was. (4) Press the red button twice and write at once. If two Wicamarades exist, or the field was not ready, it fails. (5) Compare the crab on the wall after the birth with the one in the list of rooms. If a colour or the hat differs, it fails. (6) Change the name on the sheet, then agree with a sentence. If the Wicamarade has the other name, it fails. (7) Ask a question while the sheet waits, then ask to see the sheet again. If a Wicamarade exists, it fails. (8) Open the sheet in two windows, change who it works for in one, and press the red button in the other as it changes. If one is made for a payer that window did not show, it fails. (9) With the keyboard alone, count the presses of Tab from an answer to the first control of the next question. More than one fails.
From: the owner's idea that the button opens "a conversation with a Wicamarade that has no name", which another script leads to make a new one; the owner then accepted the white crab that takes its colours at the end, and the quiet link that keeps the form.

## Words

- An agent is a **Wicamarade** (plural Wicamarades) in every text the person reads, whoever made it: a Wicamarade another one made is a Wicamarade like the others, in the same list ([ADR 0057](../../../docs/adr/0057-an-agent-has-many-conversations-and-channels-gather-several.md)). A conversation without a Wicamarade is a **quick question**.
- Words such as agent, sub-agent, harness, journal, session, token, environment, MCP or tool call never appear in the interface. The page of spending is the one place that counts in tokens, because the person asks for them there. Where the person must deal with the thing, use the word of daily life: a machine, a tool, a model, a key. A Connector keeps its name only in Settings.
- Texts are plain, and say what the person can do and what will happen, never how Wica works ([ADR 0026](../../../docs/adr/0026-interface-structure.md)).
- Every text exists in English, the source, and in French, and the page shows the language of the person ([ADR 0098](../../../docs/adr/0098-wica-speaks-the-language-of-the-person.md)). No text is written in a screen: it lives in `apps/web/src/language`, by area. A French text says the meaning at its place on the screen rather than the English words, says « tu » to the person, and keeps out the words listed above in French too. Being longer, it is looked at on a phone before it is kept.
- In French, a Wicamarade keeps its name, a quick question is a « question rapide », a room a « pièce », a channel a « salon », the shelf the « étagère », and a bank a « banque ».

Test: search the interface strings for those words, and every hit outside Settings fails. This belongs in a check over the strings.
From: "agents are called Wicamarades in the interface"; every agent is of the same kind, so none is shown as a child of another.

## A sentence is not an aside

The design system sets its italic serif for a few words at most: a label, a credit, a state. A sentence that explains, such as a field's hint, an empty list, what a fold holds or what a Connector does, is set in the plain reading face at the ink of the page, because it carries what the person needs to understand the screen. The design system's README holds this rule for every app, under "Type".

Test: find every italic serif in a screenshot and count its words. More than a few, or ending in a full stop, fails.
From: the hints and empty states were set in grey italic, which reads as a placeholder or as disabled text, and the reviews called the easiest-to-miss text the one that does the explaining.

## Icons

The design system's README holds this rule: icons come from the organisation's [wic-icons](https://github.com/Workers-Intelligence-Commons/wic-icons) repository, recut as cut paper in one ink, like the logos. In Wica, an icon takes `currentColor`, so its ink is always one of the design system's, with no outline and no second colour. Sizes are 16, 20 or 24 pixels. The icons are part of Wica's build, and nothing loads from a CDN.

Tests: (1) Every icon in the code comes from wic-icons. (2) No icon has a `fill` or `stroke` other than `currentColor`. (3) The built app requests no icon from another origin.
From: all icons are recut to look like cut paper, like the logos, and the set lives in its own repository of the organisation, wic-icons.

## Theme

The theme and the language follow the system, with a manual choice of each in Settings (Appearance) only, so that the control lives in one layer. Wica keeps the choice for the person on every device, and a Wicamarade can make it when asked ([ADR 0056](../../../docs/adr/0056-everything-a-person-can-do-is-a-tool.md)). Both themes come from the design system's tokens, and nothing in Wica picks a colour outside them.

Tests: (1) With no choice made, switching the system's theme switches Wica's. (2) Grep Wica's styles for hexadecimal colours, and any hit fails.
From: "theme follows the system, with a manual choice in settings."

**The size of the text** is chosen in the same place, in one press, and holds for the whole interface on every device of the person. It makes letters and lines bigger, not the rest: what is read grows by the same share everywhere, a title by no more than what is read, and boxes make room for it. So a size of letters or of lines is never written where the build does not see it: in a stylesheet it follows by itself, and in a style of React Native it goes through `letters` (`apps/web/src/ui/letters.ts`).

Test: at the largest size, at 360 and 1280 pixels, no word is cut, nothing scrolls sideways, and every text that is read is half as big again (`apps/web/test/browser/text-size.browser.ts`).
From: "ok", of the size of the text among the ideas proposed; then "a global variable".

## Where a component lives

- A component any app of the association could use goes into the design system, in its own commit in the design system's repository, with its rules in the design system's README, its usage on its props, and tests. Wica receives it through an update of the submodule. Examples: a tooltip, an icon button, a toast slot, an avatar with presence, an unread count, a turn with its work and its steps, a dock with vertical tabs, a focal sheet.
- A component that only makes sense in Wica stays in `apps/web`, built from design system components and tokens only, never with its own colours, fonts or shapes. Examples: the rail of organisations, the Wicamarade rows, the hall and its doors, a room's wall, the cost meter, the setup stage.
- The crab, the house crab included, lives in the Wica package `packages/crab`, because it belongs to Wica.

Test for a new component: "Would it make sense in another app of the association, without Wica's words?" Yes means the design system, and no means Wica.
From: the owner's split: components useful to any app go into the design system with their own commit, those specific to Wica stay in Wica.
