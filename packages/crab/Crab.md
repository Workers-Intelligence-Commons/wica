# Crab

The Wica crab, cut from paper in the inks of the current theme, so it reverses by itself on dark grounds like the Mark. Every Wica agent is the same base crab wearing small parts drawn from its id; the house crab is Wica itself.

## Use

- `<Crab seed={agent.id} size={32} />` draws an agent's crab. `size` is the height in pixels; at 40 and under the crab takes its avatar cut, with thicker scraps and no scissor jitter, so it reads at 24.
- `<Crab seed={agent.id} size={74} state="thinking" />` draws what the agent is doing (see States). A crab that changes state is given one all the time, `rest` included, so that it keeps its place and its size.
- `<Crab house size={200} />` draws Wica. Its seed is ignored.
- `<Crab house pose="card" size={420} />` draws Wica holding up a blank card above its head, for the words it cannot say. Set the text over the card's box, which `drawCrab()` returns as `card` in viewBox units and `crab()` writes in the `data-card` attribute. The card stays at tilt-1 so its text is never turned further.
- `<Crab house pose="hold" size={200} />` draws the same raised claws with no card, for a card the page draws itself above the crab, as tall as its text. The claws reach the top of the drawing, so the card overlaps it a little.
- `<Crab seed={agent.id} size={24} scrap />` draws the crab on its own scrap of paper, for a ground cut from one of its inks, such as the ochre strip of the current row of a list, where its ochre or red pieces would vanish.
- `<Crab seed={agent.id} size={32} bandana />` ties a bandana round its head, under its hat: this Wicamarade goes ahead without asking its person. The rest of the crab stays the same, and the house crab and the blank one never wear it.
- `<Crab seed={agent.id} size={32} wears={{ hat: 'cap' }} />` draws what someone chose for this crab, over what its id draws: `colours`, `hat`, `hatInk` and `decoration`, each left to the id when absent. A hat asked in the ink of the shell takes the first of the two other inks. Give `wears` everywhere the crab shows. The house crab, the blank one and the base crab never wear it.
- `<Crab blank size={88} state="rest" />` draws a crab cut from white paper, with no hat, no colour and no decoration: a Wicamarade that does not exist yet. Its seed is ignored, and it takes the states like any other. The page keeps it light in the dark theme, by the class `wica-crab-blank`. It has the shapes of every crab in the same frame, so that the crab a Wicamarade is born with takes its place without a jump.
- Without `label` the crab is hidden from screen readers, for when the agent's name is written beside it; give a label when the crab stands alone.
- `crab(seed, options)` returns the same drawing as an SVG string, filled with the tokens' CSS variables. Its third argument, `resolve`, fills with fixed colours instead, for a file that must stand alone.
- `partsFor(id)` returns the parts an id draws, without drawing, and `partsWorn(id, wears)` those it has once dressed.

A page loads `tokens.css` before drawing a crab, as for every component.

`Crab` draws page elements, `svg` and `polygon`, like the design system's `Mark`, so it draws in the web build of the interface only. The iOS and Android builds will need it drawn another way.

When still, the crab's claws rest on the ground beside its shell, tips down, so the whole outline reads as one calm shape.

## Parts

The same id always gives the same parts, and someone may then choose others in their place, with `wears`. Every agent wears a hat, so none is the bare base crab.

- Palette, 4: which ink goes on the shell, the claws and the legs. The shell is red or ochre, never ink. The ring takes the other of red and ochre.
- Hat, 6: beret, cap, hard hat, antennae, propeller, top hat; in one of the two inks that differ from the shell, tilted by one of five angles.
- Decoration, 8: none, bow tie, scarf, stripes, spots, flower, note, spark. Marks on the shell follow the rules for marks on a fill.
- Gaze, 3: left, ahead, right.

Changing `partsFor` or the order of any list changes the crab of every existing agent. The tests pin the parts of known ids for that reason.

## Objects of a room

`<RoomObject name="lamp" label="Lamp" />` draws one object cut from the same paper in the same inks: a plant, a lamp, books, a teapot, a gramophone, a poster, a window or a clock. They share one frame whose bottom is the ground, so objects side by side stand on the same line, and what hangs stays above it. Each lies on paper cut a little larger, which keeps its outline on a wall of any ink and is not seen on bare paper. They never move. Without `label` an object is hidden from screen readers.

## States

`rest`, `working` (a hammer raised), `thinking` (a claw at the chin, eyes up, scraps of thought rising), `reading` (a sheet held in both claws), `waiting` (a claw waving), `done` (eyes shut with joy, a smile), `failed` (a drop, a frown) and `asleep` (eyes shut, two Z).

- A state says something true that the application knows at that moment. The drawing never decides it.
- The hat, the colours and the decoration stay in every state. A flower follows the claw that holds it, a note or a spark goes to the other side when the gesture needs the air, and a mark on the shell is hidden only where a claw or the sheet covers it.
- At 24 to 40 px some states look alike, so a state shown that small also stands beside it in another form, such as a presence mark.
- The page moves the scraps, with the classes `wica-crab-<part>` under the `data-state` of the drawing, and stops them for a person who asked for reduced motion.

## Kept for Wica

Dark glasses, the pork-pie hat with a red band, the closed smile and the lean of tilt-3 belong to the house crab. An agent wears none of them, except the closed smile while its work is done. Agents' eyes have no rim, so they never look like glasses. Agents have an open mouth: they talk; Wica is mute and content.

## Scraps

`drawCrab()` returns the crab as scraps: polygons, each filled with one token. Some carry a `part` name (`eye`, `pupil`, `lens`, `mouth`, `hat`, `bandana`, `card`, `swing`, `rise1` to `rise3`, `mark`) for an animation to find, such as a blink.

## License

The crab's drawing is not licensed: its shapes and parts, in `src/body.ts` and `src/parts.ts`, are all rights reserved, like the monograms of the design system. The code that draws them, the `Crab` component, `crab()`, the geometry helpers and the tests, is `AGPL-3.0-or-later`, as the design system's `Mark` component is. The package declares `AGPL-3.0-or-later AND LicenseRef-WIC-Logos`, and the repository's `NOTICE` says so.
