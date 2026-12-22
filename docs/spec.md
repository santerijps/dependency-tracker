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

- `requires` links show their "needs" note as a label.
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

### Status, blocking and workability

- A type may mark one enum property as its **status property**; the node's first type with one counts. Each option maps to
  `done`, `partial` or `not done`.
- A `requires` link evaluates to **met**, **warning** or **blocked**:
    1. If the link has rules, the first matching rule decides; otherwise its fallback.
    2. Otherwise the target's status: `done` → met, `partial` → warning, `not done` → blocked.
    3. If the target has no status but has children: met when all its children are met.
       3a. A node can't be done while any of its children is not done (partly done or not done,
       their own children counted the same way). If its status says done anyway, it counts as
       partly done. Children with no status and no children don't hold it back. The status
       form greys out done options while children are unfinished.
    4. A base node with no status and no children → **unknown** (neutral: not a warning, not counted, no status icon on
       the link).
- A node is **blocked** if any of its own `requires` links is blocked.
- **Workability** (how much of the remaining work nothing blocks right now):
    - Done node (with all its children done): none. There is no work left.
    - Node with a direct blocked requirement: 0% (the link is also marked rough if applicable).
    - Leaf: 0% if blocked, else 100%.
    - Otherwise: the mean of its unfinished children's workability, each child weighted equally. Done
      children are left out; if every child is done but the node itself isn't, 100%.
    - Shown in the inspector only; the graph shows readiness instead.
- **Readiness** ("1 of 3 ready" on a node): how many of the node's own `requires` links are met. Unknown
  links don't count. Shown only on an unfinished node that requires at least one node with a status.
- **Blocked inside** ("2 blocked inside" on a parent): how many nodes at any depth inside it are blocked.
  Shown only when there are any.
- **Completion** (how far the work has got, shown as a "Done" bar):
    - Leaf: from its status meaning: done 100%, partly done 50%, not done 0%.
    - Parent: the mean of its children's completion, each child weighted equally; children with
      nothing to measure (no status anywhere below them) are left out.
    - A node with nothing to measure shows no Done bar.
- `requires` cycles are detected and flagged; links in a cycle evaluate to blocked.

### Condition builder (per link)

- Ordered list of rules: `if <condition> then met | warning | blocked`, plus a fallback.
- A condition is an AND/OR group of clauses and nested groups.
- Clause: `target.<property> <operator> <value>`, where value is a literal or a property of the
  dependent node (e.g. `target.version ≥ dependent.minVersion`).
- Operators by kind: equals, not equals, one of, not one of, <, ≤, >, ≥, before, after,
  contains, is empty, is set.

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
