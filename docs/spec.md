# Dependency Tracker — v1 spec

Status: approved 2026-12-21.

## Problem

I need one visual place to model any system (software, a project, any field) as nested
parts and dependencies, and see what is blocked and why — down to the exact leaf-level
link — without drilling down by hand.

**User:** one person, daily, on desktop or tablet. A few hundred to ~2,000 nodes per workspace.

**Success:** opening a workspace shows at a glance what is blocked, how workable each part is,
and one click on any link shows the exact chain of dependencies behind it.

## Concepts

| Concept         | Meaning                                                                      |
| --------------- | ---------------------------------------------------------------------------- |
| Workspace       | An independent graph: its own nodes, links and node types.                   |
| Node            | Has an optional name and description, and any number of types, in order.     |
| Node type       | Name + list of property definitions. Untyped nodes are "base nodes".         |
| `has` link      | Parent → child. A node has at most one parent.                               |
| `requires` link | Dependent → dependency. Carries an optional "needs" note and optional rules. |

## v1 scope

### Graph view (default view)

- Pan and zoom (mouse, trackpad, touch pinch, keyboard).
- Only top-level nodes (no parent) are shown at first.
- Clicking a node's expand control expands it **in place**: it becomes a panel holding its children, and the layout reflows with a short animation (off under `prefers-reduced-motion`).
  Collapsing hides the children again.
- Children span the panel's full width at every depth and share its borders, with no margin. Those with
  children of their own are header bars; the others are cells in two columns, listed first. A collapsed
  top-level node stays a card.
- Level shows in the shade of a header and of the fixed-width rail beside its contents (lighter is a
  child, the same shade a sibling), and each nested header names its parent.
- A cell that is linked to sits on the left and one that links onwards on the right (both: a full row),
  so links don't cross its neighbours. Children that link to each other are cards, with room for the links.
- Each node card shows: name, description, properties marked "always show", status, and
  how many of its requirements are ready (see below). A badge shows the child count when collapsed.
- A node without a type has no row above its name.
- Long content never leaves its node: a name wraps to two lines and is then cut off with an ellipsis (one
  line in a header), as are the type, status and values. The quick peek shows them in full.
  A card's status moves to a row of its own when it doesn't fit beside the type.
- **Quick peek:** hidden properties appear on hover (desktop) or via the node's info button (tablet).

### Links

- `requires` links show their "needs" note as a label. It sits near the middle of the link, where it covers no
  closed node and no other label if there is such a spot.
- **Rolled-up links:** when a node is collapsed, `requires` links from or to its hidden
  descendants are drawn from the nearest visible ancestor as one dashed link with a count (×N).
- Selecting a link (explicit or rolled-up) opens the **path panel**, which lists every
  concrete underlying link as a path, e.g. `App 1 › Feature 1 › Story 1 → Service 1`, and
  highlights them on the canvas. **Reveal** expands only the ancestors needed to show them.
- Links pass behind closed nodes and over open ones. Hovering or selecting a node brings the links of it
  and anything inside it to the front and fades the rest; a node without links fades nothing.
- **Rough links:** a `requires` link whose source or target has children is marked "rough, refine me".
  **Refine** moves that end down to a descendant. **Keep as is** clears the marker.

### Node types and properties

- Property kinds: text, long text, number, boolean, enum (single), multi-enum, date, URL,
  JSON schema.
- Per property: name, kind, required, "always show", kind-specific settings (enum options,
  number min/max, etc.).
- A node can have several types and then has the properties of all of them. The order matters, most
  specific first: the first type names the node (`Service +1`), and the first with a status property gives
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

### Node rules

This section is the complete set of rules for nodes and the `requires` links between them, as the app
works now. Change it together with the code (`src/model/status.ts`, `rules.ts`, `schema.ts`, `edit.ts`).

#### Structure

- A node has at most one parent. It can't be moved into itself or anything inside it. A node without a
  parent is top-level.
- A node can't require itself, and a second link from the same dependent to the
  same dependency can't be created. Refining a link doesn't check for that second link.
- Deleting a node deletes everything inside it and every link from or to any of those nodes.
- A node has any number of types, in order, and the properties of all of them. Without a type it is a base
  node. Adding a type keeps all values and puts it before the default types; a default type goes last.
- Removing a type from a node, or deleting the type, clears only the values of that type's properties.
- A node the user creates starts with the default types, those marked "Add to new nodes". Imported nodes
  don't get them.
- A value that doesn't fit its property (wrong kind, out of range, not an option, or missing though
  required) puts a warning tag on the node. It has no effect on progress or blocking.

#### Status

- A type may mark one dropdown (single enum) property as its **status property**.
- Each option of it counts as **done**, **partly done** or **not done**. An option may have no meaning
  yet; the type editor warns about it.
- The meaning, not the label, decides everything below. In the type editor the meaning follows common
  names ("Done", "In progress", "To do") until the user picks another. Other new options start without a
  meaning. An option with a name like "Done" that counts as not done gets a warning.
- Only one type gives a node its status: the first of its types that has a status property. The status
  properties of its other types are ordinary properties, even while the first one is empty. Putting another
  type first can therefore change the status.
- A node **has a status** when that property's selected option has a meaning. A node whose types have no
  status property, an empty status and an option without a meaning all count as no status.

#### Progress

Every node has one progress, worked out from the bottom of the tree up. The first row that fits decides:

| Node                                                   | Progress    |
| ------------------------------------------------------ | ----------- |
| Status is not done                                     | not done    |
| Status is partly done                                  | partly done |
| Status is done, and a child is partly done or not done | partly done |
| Status is done otherwise                               | done        |
| No status, and a child is not done                     | not done    |
| No status, and a child is partly done                  | partly done |
| No status, and a child is unknown                      | unknown     |
| No status, and every child is done                     | done        |
| No status and no children                              | unknown     |

- So a node's own status wins over its children, except that it can't be done before they are. Unknown
  children don't hold it back.
- A node marked done with unfinished children shows its status as a warning with their number
  ("Done · 2 open"). The form greys out done options while children are unfinished.
- Finishing all children doesn't finish a parent that has a status of its own.
- What a node requires never changes its progress: a node with a blocked requirement can still be marked
  done.

#### Links: met, warning, blocked or unknown

The first of these that applies decides the state of a `requires` link:

1. The link is part of a cycle of `requires` links → **blocked**, whatever its rules say.
2. The link has rules and one matches → the outcome of the first that does.
3. The link has rules, none matches, and it has a fallback → the fallback.
4. The dependency's progress:

| Dependency  | Link    |
| ----------- | ------- |
| done        | met     |
| partly done | blocked |
| not done    | blocked |
| unknown     | unknown |

- A **warning** comes only from a rule or a fallback. It doesn't block, but it isn't met either.
- An **unknown** link is neutral: it doesn't block, isn't counted and has no status icon.
- Only the dependency's progress counts, not whether the dependency is itself blocked.
- A rolled-up link shows the worst state of the links in it: blocked, then warning, unknown, met.

#### Blocked

- A node is **blocked** when at least one of its own `requires` links is blocked.
- Blocking doesn't spread through the tree: a blocked child doesn't make its parent blocked, nor a
  blocked parent its children. The parent shows **"2 blocked inside"** instead: the number of blocked
  nodes at any depth in it, left out when there are none.
- A done node with a blocked link still shows as blocked and is still counted.
- The summary on the canvas counts all blocked nodes and all links with a warning, hidden ones included.

#### Readiness ("1 of 3 ready")

- The number of the node's own links that are met, out of those that aren't unknown. A link with a warning
  counts as not ready.
- Shown only when the node isn't done and at least one node it requires has a status of its own.

#### Completion (the "Done" bar)

- A node with measured children: the mean of their completion, each weighted equally. Children with nothing
  to measure are left out. The node's own status isn't used.
- Any other node with a status: done 100%, partly done 50%, not done 0%.
- Otherwise there is nothing to measure, and no bar.
- Completion never decides blocking; progress does. A parent whose children are all done shows 100% but
  still blocks its dependents until its own status is done.

#### Workability

How much of the remaining work nothing blocks right now. The first that applies decides:

1. The node is done → no workability, as there is no work left.
2. The node is blocked → 0%.
3. It has children that aren't done → the mean of their workability, each weighted equally.
4. Otherwise → 100%.

- So once everything it requires is done, a node without unfinished children is 100% workable. Warnings and
  unknown links don't lower workability.
- A blocked parent is 0% whatever is inside it, but its children keep their own workability.
- Shown in the side panel only; the graph shows readiness instead.

#### Link rules (condition builder)

- A link has an ordered list of rules, `if <condition> then met | warning | blocked`, and an optional
  fallback for when none matches. The fallback has no effect on a link without rules.
- A condition is a group in which all (AND) or any (OR) of the items must hold. Items are clauses and
  nested groups.
- Clause: `target.<property> <operator> <value>`. The target is the dependency. The value is fixed or a
  property of the dependent node; on both sides, the properties of all the node's types can be used (e.g. `target.version ≥ dependent.minVersion`).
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

### Workspaces

- Create, rename, duplicate, delete, switch.
- Export one workspace to a JSON file; import a JSON file as a new workspace.
- Property ids are unique in a workspace. An import, or opening an older workspace, renames those that
  several types share, along with the values and rules that use them.
- An import first lists everything it would drop, change or hide, and what is probably unintended. The
  user can copy the list, cancel, or import anyway. A file without problems is imported at once.
- **Copy instructions for AI** copies [a guide](agent-guide.md) that lets any AI agent write a workspace
  file. The same check runs from the command line.

### Search

- `/` or `Ctrl/⌘+K` opens a search palette matching names, descriptions and property values.
- Choosing a result expands its ancestors, selects it and zooms to it.

### Editing

- Create nodes and links from the canvas (toolbar, keyboard, drag from a node's handle).
- Edit in a side panel. Delete with confirmation when children would be affected.
- Undo/redo for every change (`Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z`).

### OpenAPI import

- OpenAPI 3.x, JSON or YAML, from a file or pasted text.
- Creates an API node with one child node per operation (method + path), holding summary,
  request schema and response schemas (JSON schema properties). Internal `$ref`s are resolved.
- Re-importing into an existing API node merges operations by method + path.

### Endpoint view

- A node with a parameters, request or response schema opens on a readable Spec tab in the side
  panel; its Edit tab has the usual form. A full view shows request and response side by side.
- Parameters are grouped by place (path, query, headers, cookies). Each field shows its name, type
  in plain words, description, limits and allowed values. Required request fields and optional
  response fields are marked.
- Success responses come first; errors follow, closed until opened.
- Two levels of nesting are open. Deeper objects are folded, unless they have at most three simple
  fields. "Expand all" opens the rest. An object that contains itself stops at the repeat.

### UI

- First-class desktop and tablet layouts. Side panels and toolbar can be hidden.
- WCAG 2.2 AA: keyboard operable, visible focus, 4.5:1 text contrast, 24×24 px minimum targets.

## Non-goals (v1)

- Multiple users, sync, accounts, any backend.
- Integrations (Jira, CI, …) and help with stale statuses.
- Mobile layout.
- Multiple parents per node.
- Link kinds other than `has` and `requires` (data model leaves room for them).
- Saved rule presets.
- Version history beyond undo.
- Swagger 2.0 and external `$ref`s.

## Key decisions

| Decision        | Choice                                              | Why                                                               |
| --------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| Architecture    | Client only, static site                            | Single user, local data                                           |
| Storage         | IndexedDB (records per workspace) + JSON export     | Structured data, thousands of records                             |
| Settings        | `localStorage`, keys prefixed `dependency-tracker:` | Small UI state                                                    |
| Status engine   | Recomputed in memory on every change                | Trivial at 2,000 nodes                                            |
| Graph rendering | React Flow (xyflow) via `preact/compat`             | Nested nodes for expand-in-place, pan/zoom/touch, component nodes |
| Layout          | ELK.js in a Web Worker, lazy-loaded                 | Proper compound (nested) layout; keeps first load small           |
| OpenAPI         | `yaml` (lazy-loaded) + own internal `$ref` resolver | Avoid heavy parsers                                               |

## Stack

- Bun 1.5 (runtime, bundler, test runner), TypeScript everywhere.
- Preact; `preact/compat` aliased as `react`/`react-dom` only for React Flow.
- Vanilla CSS with custom properties.
- GitHub Pages hosting; GitHub Actions for format, lint, typecheck, test, deploy.

## Milestones

1. **Scaffold** — project, CI, empty app on Pages. _Done:_ URL loads, CI green.
2. **Graph core** — sketch data hard-coded; expand/collapse, layout, pan/zoom, rolled-up links,
   path panel, Reveal. _Done:_ clicking App 1 → Service 1 shows the Story 1 path; Reveal opens
   exactly Feature 1.
3. **Editing and persistence** — CRUD nodes/links, undo/redo, IndexedDB, workspaces, JSON
   export/import. _Done:_ a workspace survives reload and an export/import round trip.
4. **Node types** — type editor, all property kinds, validated forms, always-show, quick peek.
   _Done:_ create a "Service" type and nodes of it with validation.
5. **Status and rules** — status mapping, blocking, workability, condition builder, rough markers,
   "needs" labels. _Done:_ sketch shows 50% / 100% / 75%; staging/prod rule shows a warning.
6. **Search and polish** — palette, hideable panels, shortcuts, tablet touch, a11y pass.
   _Done:_ `/` finds a hidden node; whole app usable by keyboard.
7. **OpenAPI import** — _Done:_ the Petstore sample produces an API node with operation children
   and schemas.

## Without JavaScript

The page says what the app does and that it needs JavaScript. Search engines and AI assistants read the same text.
