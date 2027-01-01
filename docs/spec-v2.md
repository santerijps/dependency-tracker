# Dependency Tracker — v2 spec

Status: approved 2027-01-01. Milestone 1, the [prototype](../prototype/README.md), is built; the app is not. Until it is, [spec.md](spec.md) describes the app.

Mock-ups: <https://claude.ai/artifact/VZa21mN19RL4iW6GtgGf6a> (private to the owner). Where they differ
from this text, the text wins.

This spec covers what changes. Anything in [spec.md](spec.md) that isn't mentioned here stays: node types and
properties, the condition builder, workspaces, search, undo, OpenAPI import, the endpoint view and accessibility.
When v2 ships, the two become one file again.

## Problem

I want to look at a system at the level I'm thinking at, and still trust what I see.

v1 draws children inside their parent. That one choice says three things at once: who a node belongs to, how
detailed it is, and whether it is visible. So:

- I can open one branch, but not ask for "all features, no tasks".
- Something two parts share can only live in one of them.
- An API that an app relies on is part of the picture of the app, but not inside it, and has no natural place.

**Success:**

- Two clicks take me from any view to "only apps and APIs" or "features and above".
- Hiding nodes never hides that something is blocked.
- Selecting a node shows what it is part of, made of and relies on, whoever makes it.
- I can add a relationship of my own, with its own rules, without touching code.

## Concepts

| Concept      | Meaning                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------- |
| Node         | As in v1, but without a parent of its own. Every relation to another node is a link.        |
| Main type    | The first of a node's types. It names the node, and decides its level and the type filter.  |
| Level        | A named step in an ordered list, top first. A type is on one level or on none.              |
| Relationship | A kind of link: a name, the name read backwards, and what it does.                          |
| Link         | `first —relationship→ second`, with an optional note.                                       |
| Home         | The first node of a link whose relationship hides, such as `contains`. Any number per node. |
| Inside       | Everything reached from a node through such links, at any depth.                            |
| View         | A saved choice of levels, types and relationships.                                          |

## Levels

- The user defines the list: name, order, and the types on each level. The number shown is the position, so
  reordering renumbers and nothing else changes.
- Several types can share a level, such as App and API. Levels belong to types, not to nodes or relationships.
- Nodes whose main type has no level, and nodes without a type, are in **No level**. It is always last, and can be
  shown or hidden like a level.
- Deleting a level moves its types to No level.
- A home is usually on a higher level than what it contains, but doesn't have to be. Skipping levels is fine. A
  home on a _lower_ level is allowed, and the import check warns about it.

## Relationships

### What a relationship does

Three switches, each on or off. There are no other effects, so it is always possible to say why a node is
blocked or hidden.

| Switch                      | Effect                                                                 |
| --------------------------- | ---------------------------------------------------------------------- |
| **Can block**               | The second node can block the first. Takes rules.                      |
| **Hides when closed**       | Closing the first hides the second. The first is a home of the second. |
| **Counts towards progress** | The second's progress counts towards the first's.                      |

With all three off, the link is only shown.

### Built in

| Name       | Backwards  | Does          | Replaces in v1 |
| ---------- | ---------- | ------------- | -------------- |
| contains   | part of    | Hides, counts | `has`          |
| depends on | needed by  | Can block     | `requires`     |
| relates to | relates to | Only shown    | —              |

They can be renamed and given another line, and `depends on` can have rules. Their switches are fixed, and they
can't be deleted.

### The user's own

- Name, backwards name, line colour and style, the three switches, and the rules.
- **Same both ways:** for relationships such as "shares code with". There is one name and no arrowhead, and the
  switches are off, because neither node is first.
- **Allowed types:** optionally, which types it goes from and to. A node fits if any of its types does. Existing
  links that no longer fit are kept and flagged, like values that no longer fit a property.
- **Never in a circle:** optional for a relationship that can block. Links that would close a circle of this
  relationship can't be made.
- Deleting a relationship deletes its links. The confirmation says how many, and it can be undone.

### Links

- A node can't be linked to itself. The same two nodes can have several links, but only one per relationship and
  direction; for one that is the same both ways, one in all.
- Links that hide can't form a circle, counting all such relationships together. The same goes for links that
  count. Turning a switch on is refused if it would make a circle, and the message lists the links in it.
- "Rough, refine me" stays, for links that can block.

## Blocking rules

A relationship that can block has an ordered list of rules and an optional fallback, as links have in v1: `if
<condition> then ready | warning | blocked`. "Ready" is the app's word for v1's "met".

The first of these that applies decides a link's state:

1. It is part of a circle of links that can block, of any relationships → **blocked**.
2. The link has its own rules → the first that matches, or else its own fallback, or else the second node's
   progress. The relationship's rules are then not used.
3. The relationship has rules → the first that matches, or else its fallback.
4. The second node's progress, as in v1: done → ready, partly done or not done → blocked, unknown → unknown.

- A rule on a relationship can use the properties of every type it is allowed to connect, grouped by type. A
  property that the node doesn't have counts as empty.
- One new clause works for any type: the second node's **progress** is done, partly done, not done or unknown. This
  makes "starts after, in progress is enough" possible.
- The link's panel says what decided its state: the circle, its own rule, the relationship's rule or the progress.

Example, "deploys after": Prod is Deployed → ready; Staging is Deployed → warning; otherwise → blocked.

## Several homes

- A node is one node, drawn once, with a line from each home. Its card says "2 homes".
- **Hiding:** it is hidden by closing only when all its homes are closed or hidden that way themselves.
- **Deleting:** deleting a node also deletes what is inside it, except nodes that still have a home left. The
  confirmation lists what goes and what stays.
- **Removing a home** only removes the link. A node without homes is fine.
- **Blocked inside** and other counts count each node once, however many ways it is reached.
- **Many homes:** with more than three homes, the lines to them are drawn only when the node or one of those homes
  is selected or hovered.

### Progress, completion and workability

"Children" below are the nodes linked by a relationship that counts.

- **Progress** keeps v1's table.
- **Completion** becomes the mean of the distinct _bottom nodes_: those below the node with a measured status and
  no measured children of their own. Each counts once. A node without any uses its own status, as in v1.
- **Workability** becomes the share of distinct unfinished bottom nodes that can be worked on now. One counts as
  blocked if it is blocked itself, or if every way down to it passes a blocked node. A blocked node is still 0%, and
  a done node has none.

**This changes percentages.** v1 takes the mean of the direct children, so a feature with one task weighs as much as
one with twenty, and a shared task would count twice. In the sample, Web shop goes from 8% to 10%.

## The map

### Layout

- Each shown level with nodes is a row, top level first, with its name and "5 of 7" on the left.
- Nodes never contain other nodes. Lines show every relationship.
- A node sits near its homes. Nodes that contain others on the same level get a row of their own inside that
  level's row.
- Neighbouring hidden levels share one strip, such as "10 levels: Service to Field, 21 hidden, 2 blocked". Choosing
  it shows the first of them.
- Cards keep what they show in v1. Nodes can't be placed by hand.

### What is shown

A node is shown when all of these hold:

1. Its main type isn't hidden.
2. It has no home, or at least one home that isn't closed and isn't itself hidden by closed homes.
3. Its level is shown, or one of its homes was opened by hand.

Every card with something hidden inside has a `+3` button that opens that one node, whatever the levels say. An open
one has `−`. Choosing levels or a view clears what was opened and closed by hand.

### Nothing disappears silently

- **Lines move up.** When an end of a link is hidden, the line goes to its nearest shown home, or to each of them if
  there are several. Such lines are dashed, with ×N when they stand for several links. Links of different
  relationships are never merged.
- **No shown home:** the other end says "1 link to hidden".
- **A hidden node between** two shown ones gives a dashed `contains` line, and the lower card says "in Checkout".
- A card says "1 blocked inside" when the blocked node is out of sight.
- The bar below always shows "14 of 20 nodes shown" and "2 blocked, 1 out of sight".
- Hiding a relationship hides only its lines. It still blocks, counts and hides.

### Filters

Four menus that stay the same size however many entries there are. Each has a search field and shows its state.

| Menu          | Shows                           | Entries                                                      |
| ------------- | ------------------------------- | ------------------------------------------------------------ |
| View          | The view's name, or "Not saved" | Saved views, "Save this view"                                |
| Levels        | "Feature and above", "2 of 14"  | A checkbox per level with its node count, and "Down to here" |
| Types         | "All 38", "12 of 38"            | A checkbox per type, grouped by level, and "Only"            |
| Relationships | "All 14", "3 of 14"             | A checkbox per relationship, and "Only"                      |

- Levels are the main control; types are for exceptions. "Clear filters" resets types and relationships.
- A view remembers the three choices, not what was opened by hand. "Feature and above" is stored as such, so a level
  added above Feature later is included. Types and relationships are stored by what is hidden, so new ones show.
- Views are part of the workspace and its export. They can be renamed, updated and deleted.
- The current choices are remembered per workspace on this device. A workspace opened for the first time shows its
  top level and No level.
- If a choice would show more than 300 nodes, the app says how many, and asks before drawing them.

### Selecting

Selecting a node fades what isn't related to it and opens the side panel with these groups, each left out when
empty:

| Group     | Contains                                                                 |
| --------- | ------------------------------------------------------------------------ |
| Part of   | Its homes                                                                |
| Made of   | What it contains, with status, and other homes: "also in Mobile app"     |
| Relies on | Links that can block, from it or anything inside it, to nodes outside it |
| Needed by | The same, the other way round                                            |
| Other     | Links that are only shown, under the relationship's name                 |

Choosing an entry, a search result or **Reveal** shows the nodes by opening one way down to each, through homes that
are already shown where possible. If a type filter hides one, that type is turned on again.

### Focus

One node in the centre: what it is made of on the right, what it relies on and what needs it on the left, the rest
below. Choosing another card moves it to the centre. Opened from the side panel; `Esc` goes back to the map.

## Editing

- **Link:** choose the first node, the second and the relationship. The last one used is suggested, and those that
  don't allow these types are greyed out with the reason. Dragging from a node's handle does the same.
- **Node form:** "Part of" lists the homes, to add or remove.
- **Add inside** makes a node with a `contains` link from the selected one.
- **Model** replaces _Types_ in the toolbar, with the tabs Levels, Types and Relationships. All three lists are
  searchable, and levels can be reordered by dragging and by keyboard.
- Arrow keys: left and right within a row, up and down along homes and contents.

## Data

```ts
interface Workspace {
	id: string;
	name: string;
	levels: { id: string; name: string }[]; // top first
	types: Record<string, NodeType>; // + levelId?: string
	relationships: Record<string, Relationship>;
	nodes: Record<string, GraphNode>; // without parentId
	links: Record<string, Link>;
	views: View[];
}

interface Relationship {
	id: string; // built in: "contains", "depends-on", "relates-to"
	name: string;
	backwards: string;
	bothWays?: boolean;
	blocks: boolean;
	hides: boolean;
	counts: boolean;
	noCircles?: boolean;
	fromTypeIds?: string[]; // unset: any type
	toTypeIds?: string[];
	rules?: Rule[];
	fallback?: RuleOutcome;
	line: { color: string; style: "solid" | "dotted" }; // dashed is for lines that moved up
}

interface Link {
	id: string;
	relationshipId: string;
	from: string; // the first node
	to: string;
	note: string; // v1: needs
	roughAccepted?: boolean;
	rules?: Rule[];
	fallback?: RuleOutcome;
}

interface View {
	id: string;
	name: string;
	levels: { downTo: string } | { only: string[] }; // level ids, or "none" for No level
	hiddenTypeIds: string[];
	hiddenRelationshipIds: string[];
}
```

With `downTo`, No level is shown too.

### Upgrading from v1

- The file version becomes 3. Files of versions 1 and 2 can still be imported.
- `parentId` becomes a `contains` link from the parent. `requires` links become `depends on`, with their notes,
  rules and fallbacks.
- v1 could end up with two `requires` links between the same nodes, by refining one. Both are kept and flagged.
- **Levels are suggested:** each type goes to the depth where most of its nodes are, the higher one in a tie. A level
  is named after the type with the most nodes on it. Nodes without a type are in No level. After the upgrade the
  app opens the Levels tab once, so the user can correct this.
- The old workspace is kept on the device, and can be exported from the workspace menu, until the user deletes it.
- Blocking gives the same result for every node and link as before. Completion and workability can differ, as above.

The [agent guide](agent-guide.md), the import check and `check-workspace` move to version 3. They report unknown
levels and relationships, circles, and links between types that aren't allowed.

OpenAPI import makes `contains` links from the API to its endpoints. Merging looks at the endpoints the API contains.

## Milestones

1. **Try the map at full size.** A throwaway prototype of rows, moved-up lines and several homes, with 2,000
   generated nodes, 4,000 links and 14 levels. _Done:_ choosing a level redraws 200 shown nodes within half a second,
   and the user can follow the lines at that size. **If not, stop and rethink the layout before going on.**
2. **Model.** Levels, relationships, links with homes, upgrade, file version 3, import check, agent guide. _Done:_ v1
   exports import with the same blocked nodes and links.
3. **Map.** Rows, open and close, moved-up lines, counts of what is hidden, selection and side panel. Replaces the
   nested view. _Done:_ no combination of filters in the tests loses a blocked node from the counts.
4. **Filters and views.** _Done:_ the menus work with 14 levels and 38 types, by mouse, touch and keyboard.
5. **Model editor.** Levels and relationships, with rules. _Done:_ "deploys after" can be made and blocks as in the
   example.
6. **Focus.**

Each milestone follows [VERIFY.md](../VERIFY.md). 2 and 3 ship together, as v1's map can't show several homes.

## Non-goals

- Effects other than the three, or rules that change nodes.
- A level set on a single node.
- Weights: bottom nodes all count the same.
- Placing nodes by hand, and links between workspaces.
- Keeping the nested view as an option.
- v1's non-goals, except several parents and other kinds of links.

## Results of milestone 1

Measured with the prototype in Chromium at 1440 × 900, with 205 nodes shown out of 2,000:

| Question                                 | Result                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| Redrawn within half a second?            | Yes: under 100 ms, and about 130 ms on a processor slowed down four times |
| One row per level, as in the mock-ups?   | No: the map gets 15,900 px wide, and fits the screen only at 9% zoom      |
| Rows wrapped to the shape of the screen? | Yes: names can be read with the whole map in view                         |
| All dependency lines at once?            | No: even at 45 nodes, the 71 blocking ones alone can't be told apart      |
| Dependency lines of one node at a time?  | Yes, in our own look at the screenshots. **For the user to confirm.**     |
| Only one node and what it is linked to?  | Yes: 7 nodes for a typical node, 30 or fewer for 95%, 64 at most          |

The data is made up, and probably more tangled than a real system. Times are with the default lines; drawing all
1,041 takes up to about 350 ms on the slowed-down processor. The prototype leaves out the strips for hidden levels, the limit of three homes and
views.

Proposed changes to _The map_, once confirmed:

- **Start small.** A workspace opened for the first time shows its top level. If that is a single node, the node is
  opened too.
- **Show only.** The user picks one or more nodes, by search, double-click or the side panel, and the map shows only
  those and what they are linked to: their homes, what they contain, and the other ends of their links. Levels aren't
  used meanwhile; type and relationship filters are. Other nodes can be added and removed, and there is a way back to
  the previous choice and to the map. This replaces _Focus_, which showed one node on a screen of its own.
- Links from things inside a picked node count as its links. Their other ends are shown on the picked node's own
  level, so a product is linked to products, not to hundreds of tasks.
- **One line per pair.** All links between two shown nodes, except `contains`, share one line: ×N, an arrow at each end
  that is linked to, and the colour of the worst state. The side panel lists them. This replaces "links of different
  relationships are never merged".
- A level with many nodes wraps into several lines of cards, as wide as suits the screen.
- **Room.** Lines side by side are 20 px apart, and levels are clearly apart from each other. Only when more than six
  lines run side by side do they move closer, to 8 px at the least. The number of columns is the one that shows the
  map largest.
- **Shared trunks.** The lines from a node to what it contains start as one, as in a family tree. Links between nodes
  side by side run around each other, the shortest nearest to the cards, with their count on the line.
- Lines run between cards, never behind one. Selecting a node moves nothing.
- With more than 30 dependency lines, the map draws only the lines to homes. Cards still say what is blocked, and
  selecting a node draws its own lines. A menu, _Lines_, can draw more.
- Zoomed out, a card is only its name, larger, and tinted when something in it is blocked. Its `+` or
  `−` appears when it is pointed at or selected.
- A link between two nodes inside the same shown node draws no line, also when one of them has other homes.
