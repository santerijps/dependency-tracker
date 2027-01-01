# Dependency Tracker — spec

Version 2, approved 2027-01-01. Change it together with the code.

Mock-ups: <https://claude.ai/artifact/VZa21mN19RL4iW6GtgGf6a> (private to the owner). Where they differ
from this text, the text wins.

## Problem

I need one visual place to model any system (software, a project, any field) as parts and the relationships
between them, and see what is blocked and why. I want to look at it at the level I'm thinking at, and still
trust what I see.

**User:** one person, daily, on desktop or tablet. A few hundred to ~2,000 nodes per workspace, with dozens of
types and levels.

**Success:**

- Two clicks take me from any view to "only apps and APIs" or "features and above".
- Hiding nodes never hides that something is blocked.
- Selecting a node shows what it is part of and made of, and its dependencies and dependents, whoever makes it.
- One click on any line shows the exact links behind it.
- I can add a relationship of my own, with its own rules, without touching code.

## Concepts

| Concept      | Meaning                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------- |
| Workspace    | An independent graph: its own nodes, links, levels, types and relationships.                |
| Node         | A part of the system, with any number of types. Every relation to another node is a link.   |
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

| Name       | Backwards  | Does          |
| ---------- | ---------- | ------------- |
| contains   | part of    | Hides, counts |
| depends on | needed by  | Can block     |
| relates to | relates to | Only shown    |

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
- **Rough links:** a link that can block, with something inside either of its nodes, is marked "rough, refine me".
  **Refine** moves that end down to a node inside. **Keep as is** clears the marker.

## Node types and properties

- Property kinds: text, long text, number, boolean, enum (single), multi-enum, date, URL,
  JSON schema.
- Per property: name, kind, required, "always show", kind-specific settings (enum options,
  number min/max, etc.).
- A node can have several types and then has the properties of all of them. The order matters, most
  specific first: the first type, its **main type**, names the node (`Service +1`) and gives it its level, and the first with a status property gives
  it its status. Another type's status is then an ordinary property, and the form says so.
- Properties of the same name in two types stay separate. Forms group them by type; elsewhere they are
  shown as `Tracked: Owner`.
- Removing a type from a node, or deleting the type, clears only that type's values (with undo).
- **Default types:** a type marked "Add to new nodes" is given to every node the user creates. Turning it on
  or off changes no existing node; a button adds the type to those without it. Imports don't get
  default types. A type added by hand goes before the default ones.
- Types don't contain other types.
- Node forms are generated from the types and validated live; invalid values are shown inline
  and cannot be saved.
- Changing a type after nodes use it: values that no longer fit are kept and flagged as invalid
  on the node until fixed. Removing a property removes its values (with undo).

### Status

- A type may mark one dropdown (single enum) property as its **status property**.
- Each option of it counts as **not started**, **in progress** or **done**. Only done unblocks what depends on the
  node, and only done counts as [done](#completion); in progress is counted as started. An option may have no meaning yet; the type editor warns
  about it.
- A dropdown that becomes the status while nobody has named its options gets "Not started", "In progress" and "Done",
  each counting as what it says.
- The meaning, not the label, decides everything below. In the type editor the meaning follows common
  names ("Done", "In progress", "To do") until the user picks another. Other new options start without a
  meaning. An option with a name like "Done" that counts as not started gets a warning.
- Only one type gives a node its status: the first of its types that has a status property. The status
  properties of its other types are ordinary properties, even while the first one is empty. Putting another
  type first can therefore change the status.
- A node **has a status** when that property's selected option has a meaning. A node whose types have no
  status property, an empty status and an option without a meaning all count as no status.

#### A status that follows the children

A node with a status property gets its status from its children when at least one of them has a status. The
children are the nodes linked by a relationship that counts, such as `contains`.

| Children that have a status | The node's status |
| --------------------------- | ----------------- |
| All done                    | done              |
| All not started             | not started       |
| Anything else               | in progress       |

- It works from the bottom up, so a child's own status may follow its children in turn. A child without a status
  property is looked through: the nearest nodes below it that have a status count instead.
- Children with no status don't count, so an empty one doesn't hold the node back.
- The node gets the first option with that meaning. When its own value already has that meaning, it stays, so the
  user can still choose between "In progress" and "In review". The form greys out the other options and says why.
- A type may lack an option with that meaning. In progress and not started then stand in for each other, and for
  done. Done never stands in for them: with only done options, the status is empty. A status property whose options have no
  meaning at all doesn't follow.
- It is the node's status everywhere: on the map, in the peek, in search, in rules and for blocking.
- It is never saved. The node's own value stays in the workspace and in exports, and counts again when no child
  has a status.

## Blocking

### The state of a link

The first of these that applies decides the state of a link that can block:

1. It is part of a circle of links that can block, of any relationships → **blocked**, whatever its rules say.
2. The link has its own rules → the first that matches, or else its own fallback, or else the second node's
   progress. The relationship's rules are then not used.
3. The relationship has rules → the first that matches, or else its fallback.
4. The second node's progress: done → **ready**, in progress or not started → **blocked**, unknown → **unknown**.

- A **warning** comes only from a rule or a fallback. It doesn't block, but it isn't ready either.
- An **unknown** link is neutral: it doesn't block and isn't counted.
- Only the second node's progress counts, not whether that node is itself blocked.
- The link's panel says what decided: the circle, its own rule, the relationship's rule or the progress.

### Rules

A relationship that can block, and each of its links, can have an ordered list of rules,
`if <condition> then ready | warning | blocked`, and an optional fallback for when none matches. Example,
"deploys after": Prod is Deployed → ready; Staging is Deployed → warning; otherwise → blocked.

- A condition is a group in which all (AND) or any (OR) of the items must hold. Items are clauses and
  nested groups.
- Clause: `target.<property> <operator> <value>`. The target is the second node. The value is fixed or a
  property of the first node (e.g. `target.version ≥ dependent.minVersion`). On a link, the properties of all
  the nodes' types can be used; on a relationship, those of every type it may connect, grouped by type. A
  property that the node doesn't have counts as empty.
- One clause works for any type: the second node's **progress** is done, in progress, not started or unknown.
- Operators by property kind; "is empty" and "is set" work on every kind:

| Kind         | Other operators                                 |
| ------------ | ----------------------------------------------- |
| Text, URL    | equals, doesn't equal, contains                 |
| Long text    | contains                                        |
| Number       | equals, doesn't equal, <, ≤, >, ≥               |
| Yes / no     | equals                                          |
| Dropdown     | equals, doesn't equal, is one of, is not one of |
| Multi-select | contains                                        |
| Date         | equals, is before, is after                     |
| JSON schema  | none                                            |

- Text is compared without regard to case or surrounding spaces, and options by their labels.
- When either side is empty, every operator except "is empty" and "is set" fails, "doesn't equal" and
  "is not one of" included.
- A rule with an unfinished part (an empty group, no property, no value, or a property that no longer
  exists) never matches.

### Blocked nodes

- A node is **blocked** when at least one of its own links that can block is blocked.
- Blocking doesn't spread through homes: something blocked doesn't make its home blocked, nor the other way
  round. A card says "2 blocked inside" for the blocked nodes in it that are out of sight.
- A done node with a blocked link still shows as blocked and is still counted.

### Readiness ("1 of 3 ready")

- The number of the node's own links that are ready, out of those that aren't unknown. A link with a warning
  counts as not ready.
- Shown only when the node isn't done and at least one node it depends on has a status of its own.

### Progress

“Children” here are the nodes linked by a relationship that counts, such as `contains`. Every node has one
progress, worked out from the bottom up. The first row that fits decides:

| Node                                  | Progress    |
| ------------------------------------- | ----------- |
| Status is not started                 | not started |
| Status is in progress                 | in progress |
| Status is done                        | done        |
| No status, and a child is not started | not started |
| No status, and a child is in progress | in progress |
| No status, and a child is unknown     | unknown     |
| No status, and every child is done    | done        |
| No status and no children             | unknown     |

- The status is the one that [follows the children](#a-status-that-follows-the-children) where it does, so a node
  can't be done before they are, and is done once they are.
- What a node depends on never changes its progress: a blocked node can still be marked done.

### Completion

- Counted over the distinct _bottom nodes_: those below the node with a measured status and no measured children
  of their own. Each counts once, however many ways it is reached.
- **Done** is the number and share that are done: "2 done (40%)". What is in progress adds nothing to it, and it says
  100% only when all are done.
- **Started** is the number and share that are in progress: "2 started (40%)". Left out when there are none.
- A node without any shows neither: its own status says it.
- **Progress** lists those nodes in the side panel. Choosing the figures on a card, or "Progress" in the node's
  panel, opens it. It has a bar, filters with counts (done, started, not started, blocked) and a search.
    - What is started comes first, then what isn't, then what is done. Each says its status and its homes.
    - Blocked are those that can't be worked on now, as in [workability](#workability), with what they wait for, or
      which node they are in is blocked. That the listed node itself is blocked is said once, at the top.
    - Choosing one goes to it on the map, and the list stays open. From there its details can be opened.
- Completion never decides blocking; progress does.

### Workability

How much of the remaining work nothing blocks right now. Shown in the side panel only.

- A done node has none, as there is no work left. A blocked node is 0%.
- Otherwise it is the share of distinct unfinished bottom nodes that can be worked on now. One counts as blocked
  if it is blocked itself, or if every way down to it passes a blocked node. Without any, it is 100%.

## Several homes

- A node is one node, drawn once, with a line from each home. Its card says "2 homes".
- **Hiding:** it is hidden by closing only when all its homes are closed or hidden that way themselves.
- **Deleting:** deleting a node also deletes what is inside it, except nodes that still have a home left. The
  confirmation lists what goes and what stays.
- **Removing a home** only removes the link. A node without homes is fine.
- **Blocked inside** and other counts count each node once, however many ways it is reached.
- **Many homes:** with more than three homes, the lines to them are drawn only when the node or one of those homes
  is selected or hovered.

## The map

Pan and zoom by mouse, trackpad, touch and keyboard.

### Layout

- Each shown level with nodes is a row, top level first, with its name and "5 of 7" on the left.
- Nodes never contain other nodes. Lines show every relationship.
- A node sits near its homes. Nodes that contain others on the same level get a row of their own inside that
  level's row. A level with many nodes wraps into several lines of cards, and the number of columns is the one
  that shows the map largest.
- Neighbouring hidden levels share one strip, such as "10 levels: Service to Field · 21 hidden · 2 blocked".
  Choosing it shows the first of them.
- Nodes can't be placed by hand.
- Selecting a node moves nothing. What is opened or edited stays in its place, unless the whole map was fitted to
  the screen and its cards change: then it is fitted again.

### Cards

- A card shows the main type, name, status, completion, blocked and ready, and the properties marked
  "always show". Done and started each have a line of their own, below the status.
- Long content never leaves its card: a name wraps to two lines and is then cut off with an ellipsis, as are
  the type, status and values. The quick peek shows them in full, on hover (mouse) or with the info button.
- Zoomed out, a card is only its name, larger, and tinted when something in it is blocked. Its `+` or `−`
  appears when it is pointed at or selected.

### Lines

- **One line per pair.** All links between two shown nodes, except `contains`, share one line: ×N, an arrow at
  each end that is linked to, and the colour of the worst state. The side panel lists them.
- **Shared trunks.** The lines from a node to what it contains start as one, as in a family tree. Links between
  nodes side by side run around each other, the shortest nearest to the cards, with their count on the line.
- **Room.** Lines side by side are 20 px apart, and levels are clearly apart. Only when more than six lines run
  side by side do they move closer, to 8 px at the least.
- Lines run between cards, never behind one.
- With more than 30 dependency lines, _Automatic_ draws only the lines to homes. Cards still say what is
  blocked, and selecting a node draws its own lines.
- A link between two nodes inside the same shown node draws no line, also when one of them has other homes.

### What is shown

A node is shown when all of these hold:

1. Its main type isn't hidden.
2. It has no home, or at least one home that isn't closed and isn't itself hidden by closed homes.
3. Its level is shown, or one of its homes was opened by hand.

Every card with something hidden inside has a `+3` button that opens that one node, whatever the levels say. An open
one has `−`. Choosing levels or a view clears what was opened and closed by hand.

### Nothing disappears silently

- **Lines move up.** When an end of a link is hidden, the line goes to its nearest shown home, or to each of them if
  there are several. Such lines are dashed. **Show both ends** in the side panel shows only the nodes needed.
- **No shown home:** the other end says "1 link to hidden".
- **A hidden node between** two shown ones gives a dashed `contains` line, and the lower card says "in Checkout".
- A card says "1 blocked inside" when the blocked node is out of sight.
- The bar below always shows "14 of 20 nodes shown" and "2 blocked, 1 out of sight".
- Hiding a relationship hides only its lines. It still blocks, counts and hides.

### Filters

Five menus that stay the same size however many entries there are. Each shows its state, and the three long
ones have a search field. `Esc` closes an open menu, here and for workspaces, and leaves the selection as it is.

| Menu          | Shows                           | Entries                                                      |
| ------------- | ------------------------------- | ------------------------------------------------------------ |
| View          | The view's name, or "Not saved" | Saved views, "Save this view"                                |
| Levels        | "Feature and above", "2 of 14"  | A checkbox per level with its node count, and "Down to here" |
| Types         | "All 38", "12 of 38"            | A checkbox per type, grouped by level, and "Only"            |
| Relationships | "All 14", "3 of 14"             | A checkbox per relationship, and "Only"                      |
| Lines         | "Automatic"                     | Automatic, all, blocked, or of the selected node             |

- Levels are the main control; types are for exceptions. "Clear filters" resets types and relationships.
- A view remembers the three choices, not what was opened by hand. "Feature and above" is stored as such, so a level
  added above Feature later is included. Types and relationships are stored by what is hidden, so new ones show.
- Views are part of the workspace and its export. They can be renamed, updated and deleted.
- The current choices are remembered per workspace on this device. A workspace opened for the first time shows
  its top level and No level. If that is a single node, the node is opened too.
- _Top level_ (`C`) goes back to that, and can be undone.
- If a choice would show more than 300 nodes, the app says how many, and asks before drawing them.

### Show only

- The user picks one or more nodes, by search, double-click, `O` or the side panel, and the map shows only those
  and what they are linked to: their homes, what they contain, and the other ends of their links.
- Levels aren't used meanwhile; type and relationship filters are.
- Nodes can be added and removed. _Previous_ goes back to the choice before, and _Back to the map_ or `Esc` to the
  map as it was.
- Links from things inside a picked node count as its links. Their other ends are shown on the picked node's own
  level, so a product is linked to products, not to hundreds of tasks.

### Selecting

Selecting a node moves nothing. It fades what isn't related to it and opens the side panel with these groups, each left out when
empty:

| Group        | Contains                                                                 |
| ------------ | ------------------------------------------------------------------------ |
| Part of      | Its homes                                                                |
| Made of      | What it contains, with status, and other homes: "also in Mobile app"     |
| Dependencies | Links that can block, from it or anything inside it, to nodes outside it |
| Dependents   | The same, the other way round                                            |
| Other        | Links that are only shown, under the relationship's name                 |

Choosing an entry, a search result or **Reveal** shows the nodes by opening one way down to each, through homes that
are already shown where possible. If a type filter hides one, that type is turned on again.

## Editing

- **Link:** choose the first node, the second and the relationship. The last one used is suggested, and those that
  can't be used for these two are listed with the reason. Dragging from the dot on a card does the same.
- **Link mode** (`L`) shows the relationship of the new link. `1` to `9` choose another one, before or after the
  first node: the built-in ones first, then the user's own in the order they were made. So `L` `1` is "contains" and
  `L` `2` is "depends on". One that was chosen isn't replaced when it doesn't fit; the app says why instead.
- **Node form:** "Part of" lists the homes, to add or remove.
- **Add inside** makes a node with a `contains` link from the selected one.
- **Model** has the tabs Levels, Types and Relationships. Long lists are searchable, and levels can be
  reordered by dragging and by keyboard.
- Arrow keys: left and right within a row, up and down along homes and contents. Lines can be reached with `Tab`.
- Undo/redo for every change (`Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z`).

## Search and commands

- `/` or `Ctrl/⌘+K` opens a palette matching the names, descriptions and property values of nodes, and the names
  of commands. `Ctrl/⌘+Shift+P` or `>` opens it with `>` typed, which finds only commands.
- Choosing a node opens one way down to it, selects it and zooms to it. `Shift+Enter` shows only that node.
- There is a command for nearly everything else that the app can do: nodes and their types, homes and properties, links
  of each relationship in both directions, what the map shows, views, levels, types, relationships and
  workspaces. What takes a form, such as rules and the settings of a type, is opened by one. A new feature comes with its command.
- Commands for a node or link are about the selected one, which is named beside them. With nothing selected they ask
  for it first.
- A command asks for what it needs in the same palette, one question at a time. `Backspace` in an empty field goes back. What
  can't be chosen is listed with the reason, and a value that doesn't fit isn't accepted.
- Words can be typed in any order and in part: "link dep" finds "Link: depends on…".
- What a command did where it can't be seen is said in a message, with Undo.

## Workspaces

- Create, rename, duplicate, delete, switch.
- Export one workspace to a JSON file; import a JSON file as a new workspace.
- Property ids are unique in a workspace. An import, or opening an older workspace, renames those that
  several types share, along with the values and rules that use them.
- An import first lists everything it would drop, change or hide, and what is probably unintended. The
  user can copy the list, cancel, or import anyway. A file without problems is imported at once.
- **Copy instructions for AI** copies [a guide](agent-guide.md) that lets any AI agent write a workspace
  file. The same check runs from the command line.

## OpenAPI import

- OpenAPI 3.x, JSON or YAML, from a file or pasted text.
- Creates an API node that contains one node per operation (method + path), holding summary,
  request schema and response schemas (JSON schema properties). Internal `$ref`s are resolved.
- Re-importing into an existing API node merges operations by method + path, looking at the
  endpoints that it contains.

## Endpoint view

- A node with a parameters, request or response schema opens on a readable Spec tab in the side
  panel; its Edit tab has the usual form. A full view shows request and response side by side.
- Parameters are grouped by place (path, query, headers, cookies). Each field shows its name, type
  in plain words, description, limits and allowed values. Required request fields and optional
  response fields are marked.
- Success responses come first; errors follow, closed until opened.
- Two levels of nesting are open. Deeper objects are folded, unless they have at most three simple
  fields. "Expand all" opens the rest. An object that contains itself stops at the repeat.

## UI

- First-class desktop and tablet layouts. Side panels and toolbar can be hidden.
- WCAG 2.2 AA: keyboard operable, visible focus, 4.5:1 text contrast, 24×24 px minimum targets.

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
	note: string;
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

With `downTo`, No level is shown too. Files have version 3.

### Upgrading from version 2

Versions 1 and 2 had a parent on each node, and one kind of link. Files of both can still be imported.

- `parentId` becomes a `contains` link from the parent. `requires` links become `depends on`, with their notes,
  rules and fallbacks.
- Version 2 could end up with two `requires` links between the same nodes, by refining one. Both are kept and flagged.
- **Levels are suggested:** each type goes to the depth where most of its nodes are, the higher one in a tie. A level
  is named after the type with the most nodes on it. Nodes without a type are in No level. After the upgrade the
  app opens the Levels tab once, so the user can correct this.
- The old workspace is kept on the device, and can be exported from the workspace menu, until the user deletes it.
- Blocking and progress give the same result as before, except where a [status follows the children](#a-status-that-follows-the-children). Completion and workability can differ, as [they are counted differently](#completion).

## Non-goals

- Multiple users, sync, accounts, any backend.
- Integrations (Jira, CI, …) and help with stale statuses.
- Mobile layout.
- Effects of relationships other than the three, or rules that change nodes.
- A level set on a single node.
- Weights: bottom nodes all count the same.
- Placing nodes by hand, and links between workspaces.
- Nodes drawn inside nodes, as in version 1 of the app.
- Version history beyond undo.
- Swagger 2.0 and external `$ref`s.

## Key decisions

| Decision        | Choice                                              | Why                                                                                          |
| --------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Architecture    | Client only, static site                            | Single user, local data                                                                      |
| Storage         | IndexedDB (records per workspace) + JSON export     | Structured data, thousands of records                                                        |
| Settings        | `localStorage`, keys prefixed `dependency-tracker:` | Small UI state                                                                               |
| Status engine   | Recomputed in memory on every change                | Trivial at 2,000 nodes                                                                       |
| Graph rendering | React Flow (xyflow) via `preact/compat`             | Pan/zoom/touch, component nodes                                                              |
| Layout          | Our own, in `src/map/`                              | Rows, shared trunks and nothing moving on selection; under 100 ms for 200 shown out of 2,000 |
| Lines           | Automatic, all only when asked for                  | At 45 nodes, 71 dependency lines already can't be told apart                                 |
| OpenAPI         | `yaml` (lazy-loaded) + own internal `$ref` resolver | Avoid heavy parsers                                                                          |

## Stack

- Bun 1.5 (runtime, bundler, test runner), TypeScript everywhere.
- Preact; `preact/compat` aliased as `react`/`react-dom` only for React Flow.
- Vanilla CSS with custom properties.
- GitHub Pages hosting; GitHub Actions for format, lint, typecheck, test, deploy.
