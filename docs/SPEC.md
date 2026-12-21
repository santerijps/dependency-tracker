# Dependency Tracker — MVP Spec (v1.2)

> Draw your ecosystem as **nodes inside nodes**, connect them with **dependency edges at any
> level**, and look at the same graph **from the top or as deep as you like**.

Status: draft · Audience: developers · Maintainer: a single developer (for now)
Mockups: *Dependency graph MVP mockups* (design canvas)

This version replaces v0.4. v0.4's ideas (readiness percentages, severity, mockability,
environments, forecasts, OpenAPI import) have **not been dropped**: they move to §11 *Later* and
build on this model. See git history for v0.4.

---

## 1. Problem and idea

Vendor docs describe everything a service offers. Jira describes work. Neither answers the
developer's questions:

- What does **our app** actually use from each service?
- **Where in the app** is a service's data used: which feature, which part of a feature?
- If an endpoint changes or is missing, **what is affected**?

The MVP answers them with one idea:

1. Everything is a **node**. Nodes can contain other nodes: an app contains features, a feature
   contains parts, a service contains endpoints, an endpoint contains fields.
2. A **dependency edge** connects any two nodes, at whatever level you know: "SAVU depends on
   cmapi", or more precisely "Cancel contract depends on `POST /contracts/{id}/cancel`".
3. The graph can be viewed at any **depth**. Deep edges **roll up** to the visible level: at the
   top level, SAVU → cmapi is drawn because four of SAVU's parts depend on things inside cmapi
   (three endpoints and a field). Drill in to see exactly which.

```
Edges as stored (where they are known)                       Drawn at depth 1
SAVU›Contract overview›Contract list   → cmapi›GET /contracts               ┐
SAVU›Contract overview›Status badge    → cmapi›GET /contracts›contract.status│  SAVU ─[4 deps]─► cmapi
SAVU›Contract overview›Cancel contract → cmapi›POST /contracts/{id}/cancel   │
SAVU›Billing›Invoice list              → cmapi›GET /contracts/{id}/invoices ┘
SAVU›Contract overview›Cancel contract → Payments API›POST /payments/refunds   SAVU ─[1 dep]──► Payments API
```

## 2. MVP goals and non-goals

**Goals**
- G1. Create, rename, describe, move and delete **nodes** freely, nested to any depth.
- G2. Create **dependency edges** between any two nodes, at any level.
- G3. View the graph at **depth 1, 2, 3 or all**, with deep edges **rolled up** to the visible
  nodes, and **drill into** any node.
- G4. For any node or edge, see **what it depends on, what depends on it, and what a rolled-up
  edge is made of**.
- G5. Find anything with **Ctrl+K or `/`**.
- G6. Everything runs **in the browser**, with workspaces that can be **exported and imported**
  as JSON.

**Non-goals (MVP)**
- Status, severity, mockability, environments, readiness percentages, forecasts (§11).
- OpenAPI import, sample responses, Jira links (§11).
- Fixed node kinds or custom field schemas. A node's type is just an optional label.
- Manual layout. The graph is always laid out automatically.
- Multi-user editing, auth, backend.

## 3. Data model

There are only two things: **nodes** and **edges**. "Has" (containment) is not an edge: it is the
node's `parentId`.

```ts
type ID = string; // ULID

interface Workspace {
  id: ID;
  name: string;
  description?: string;                 // markdown
  schemaVersion: 1;
  typeColors: Record<string, string>;   // "Service" → "#155E75"; chosen when a label is first used
  createdAt: string; updatedAt: string;
}

interface Node {
  id: ID;
  workspaceId: ID;
  name: string;                         // required
  type?: string;                        // optional free-text label: "App", "Service", "Endpoint"…
  description?: string;                 // markdown, optional
  parentId?: ID;                        // undefined = top-level node
  order: number;                        // position among siblings (outline order)
  createdAt: string; updatedAt: string;
}

interface Edge {
  id: ID;
  workspaceId: ID;
  fromId: ID;                           // the dependent
  toId: ID;                             // the dependency
  label?: string;                       // default "depends on"
  description?: string;                 // markdown: why / how it is used
  createdAt: string; updatedAt: string;
}
```

**Type labels.** These are suggestions, not rules: *App, Service, Feature, Part, Endpoint, Field*.
Typing a new label creates it, with an automatic colour that can be changed. The app never
behaves differently based on the label; it is for reading and searching.

### 3.1 Rules

| Rule | Why |
|---|---|
| The containment tree has no cycles (a node can't be moved into its own subtree) | It's a tree |
| No edge from a node to itself, or between a node and its **own ancestor or descendant** | Containment already says that; an edge would roll up into a self-loop |
| At most one edge per (`fromId`, `toId`) pair | Duplicates add nothing; edit the existing one |
| Edges between nodes in **different subtrees of the same parent** are allowed (Billing → Contract overview inside SAVU) | Internal dependencies are real |
| Dependency cycles (A → B → A) are allowed and shown | They exist in real systems |
| Deleting a node deletes its **whole subtree and every edge touching it**, after a confirmation that lists what will go | No dangling edges |

### 3.2 Coarse and fine edges together

You may know only "SAVU depends on Identity API" today, and later add "Login depends on
`POST /token`". Both edges can exist. When a coarse edge has finer edges under it, the inspector
says so ("also covered by 1 finer edge") and offers **Remove coarse edge**. It is never removed
automatically.

## 4. Viewing: depth, roll-up and drill-in

### 4.1 Levels and depth

- A top-level node has **level 1**, its children level 2, and so on.
- The **depth** control (1 · 2 · 3 · All) sets the deepest level drawn, relative to the current
  focus (§4.4).
- A drawn node whose children are **below** the depth is **collapsed**: a card with its type,
  its name, its **description** and `▸ 3 endpoints` (child counts by type label). The
  description is the first paragraph of the markdown as plain text, cut to two lines with `…`.
  The full text is in the inspector. A node with no description shows nothing there. A drawn node whose children are within the depth
  is **expanded**: a container box with its children inside, like the sketch.
- Any node can be expanded or collapsed by hand (click `▸`/`▾`). Manual toggles override the
  depth until the depth changes.

### 4.2 Roll-up (projecting edges onto what is visible)

For each edge `a → b`:

1. `va` = the nearest **drawn** node among `a` and its ancestors; `vb` likewise for `b`.
2. If `va == vb`, both ends are hidden inside the same collapsed node, so the edge is
   **internal**. It is not drawn, but the node shows an *internal dependencies* count.
3. Otherwise a **projected edge** `va → vb` is drawn.

Projected edges with the same `va → vb` merge into one, which remembers its **underlying edges**.

| Projected edge | Drawn as |
|---|---|
| Exactly one underlying edge, and it really is `va → vb` | A plain arrow (**direct**) |
| Anything else | An arrow with a **count pill** (`4 deps`): **rolled up** |

Clicking a rolled-up edge **reveals** exactly which nodes it connects (§4.3).

### 4.3 Selection and highlighting

- Selecting a **node** highlights it and every edge touching it or its subtree, and dims the
  rest. The inspector shows: type, name, description, *Contains*, *Depends on* and *Depended on
  by*. Each list is grouped by the visible node at the current depth, with `via …` notes showing
  which child carries the edge.
- Clicking a **direct edge** highlights it and its two end nodes and dims the rest. The
  inspector shows both ends with full paths, the label and the description.
- Clicking a **rolled-up edge** shows exactly which nodes it connects, in the graph itself
  (**edge reveal**):
  - Both end nodes open in place, but **only along the paths to the underlying edges' ends**.
    For SAVU → cmapi, SAVU shows Contract overview › Contract list, Status badge and Cancel
    contract, and Billing › Invoice list. cmapi shows GET /contracts › contract.status,
    POST /contracts/{id}/cancel and GET /contracts/{id}/invoices. Siblings that take no part
    stay hidden, and containers say how many of their children are shown (`3 of 3 parts`).
  - Each underlying edge is drawn on its own, highlighted and numbered. All other nodes and
    edges are dimmed and stay where they are, as far as the layout allows.
  - The inspector lists the same numbered edges with full paths
    (`Contract overview › Status badge → GET /contracts › contract.status`). Hovering a row
    highlights its edge, and clicking a row selects that edge.
  - **Esc**, clicking empty space or **Close** returns to the previous view. **Keep this view**
    turns the revealed nodes into ordinary manual expansions (§4.1).
  - An edge with many underlying edges (over 12) reveals the first 12 and offers **Show all**.
  - The reveal is part of `ViewState` (`revealEdge`), so the projection computes it (§8).

### 4.4 Drill-in (focus)

Double-clicking a node, or **Drill into** in the inspector, makes it the **focus**:

- The breadcrumb shows the path (`Customer apps / SAVU / Contract overview`). Clicking a crumb,
  or pressing Backspace, goes up.
- The focused node is drawn expanded, and depth counts from it.
- Nodes **outside** the focus are drawn only if an edge connects them to the focus's subtree.
  Each such node is drawn inside its ancestor chain, collapsed to the containers needed to show
  where it lives (e.g. `cmapi ▸ GET /contracts ▸ contract.status`). Unrelated siblings are hidden.

### 4.5 Layout

- Automatic, layered **left → right**: dependents on the left, dependencies on the right.
  Containers are laid out as nested groups (ELK layered, hierarchical).
- Arrows are orthogonal (straight segments with right-angle bends).
- The layout is recomputed on every structural change. Expand, collapse and focus changes
  animate (no animation under *reduce motion*).

### 4.6 Pan, zoom and large graphs

A workspace can have dozens of top-level nodes, so the graph is an endless canvas, not a page.

- **Pan**: drag empty space, scroll (mouse wheel or two-finger trackpad), `Space` + drag, or the
  arrow keys.
- **Zoom**: `Ctrl` + scroll, pinch, `+` / `−`, or the zoom control. 10 %–200 %, centred on the
  pointer. `0` resets to 100 %.
- **Fit** (`F`) shows everything. **Zoom to selection** (`Z`) frames the selected node, or the
  ends of the selected edge.
- **Zoom control** (bottom right): `−`, the current zoom (click it for 100 %), `+`, fit, zoom to
  selection, and the minimap toggle.
- **Minimap** (bottom left): the whole graph in miniature, with type colours and a frame for the
  visible area. Click or drag in it to move the view. It turns on by itself when the graph does
  not fit at 100 %, and stays as the user leaves it once toggled.
- **Semantic zoom**, so a zoomed-out graph stays readable:
  - Below 90 %, cards show the type colour, the name and one line of description, and count
    pills show only on highlighted edges.
  - Below 50 %, the description is hidden too.
  - Below 35 %, cards become coloured blocks with names on hover. Edges between the same two
    columns are bundled.
- **Finding things in a big graph**: selecting a node in the outline or search pans the view to
  it, without changing the zoom unless the node would be smaller than readable. Selecting a node
  highlights its edges and dims the rest, which makes its neighbours easy to spot even when zoomed
  out.
- **Type filter** chips above the graph show the count per type label. Turning one off hides
  those top-level nodes and rolls their edges into a `+N hidden` note on the touching nodes.
- Each workspace remembers its pan, zoom and filters (in the view state, not in the export).

## 5. Editing

| Action | Mouse | Keyboard |
|---|---|---|
| New top-level node | **+ Node** | `N` with nothing selected |
| New child | **+ Add child** in the inspector | `N` with a node selected |
| Rename | Inspector **Edit**, or double-click the name in the outline | `F2` / `Enter` |
| Description | Inspector **Edit** (markdown) | `E` |
| Type label | Picker in the new-node popover or the inspector; type to create a new one | — |
| Move to another parent | Drag in the outline | `M` → pick the parent in the palette |
| New edge | Drag from a node's handle onto another node (collapsed nodes accept it as the coarse target) | `L` → search for the target; an unknown name offers **Create “…” and link** |
| Delete | Inspector menu | `Delete` (confirms when there are children or edges) |
| Undo / redo | — | `Ctrl+Z` / `Ctrl+Shift+Z` (session history) |

The **new-node popover** opens in place inside the parent container, with name, type label and
"Tab for description". `Enter` creates the node and keeps it selected, so you can press `N`
again for its first child.

## 6. Outline, search and workspaces

- **Outline** (left panel): the whole tree. Click to select and reveal in the graph (expanding
  ancestors if needed). Drag to reorder or reparent. Nodes with dependencies show a small count.
  The panel can be hidden with the button in its header or `Ctrl+B`, which gives the graph the
  full width. A button at the left edge brings it back, and the choice is remembered.
- **Search** (`Ctrl+K` or `/`): instant fuzzy search over node names, type labels and
  descriptions, with path context (`cmapi › GET /contracts`). `Enter` selects and reveals;
  `Ctrl+Enter` drills in. The palette also lists actions (new node, change depth, switch
  workspace, export).
- **Workspaces**: create, rename, delete, switch. The last-opened workspace opens on start.
  An optional **home node** per workspace (e.g. SAVU) is the starting focus.

## 7. Storage, import and export

- IndexedDB via Dexie, behind a `Repository` interface. Tables: `workspaces`, `nodes`, `edges`.
- **Export**: one JSON file per workspace,
  `{ format: "dependency-tracker", schemaVersion: 1, exportedAt, workspace, nodes, edges }`. It is
  stable and git-friendly: sorted by id, keys sorted, pretty-printed.
- **Import**: as a new workspace, or replacing one (after a confirmation and an automatic backup
  export). Validated with zod. The rules in §3.1 are checked, and violations are listed instead of
  imported silently.
- `navigator.storage.persist()` where supported, plus an "export now" reminder when the workspace
  hasn't been exported for a while.

## 8. Technical design

**Toolchain:** Bun 1.5 for everything: `bun install`, `bun check`, `bun lint`, `bun fmt`,
`bun test`, and bundling with `Bun.build` (HTML entry). No Vite, ESLint, Prettier or tsc.

**UI runtime:** Preact by default; React as a build-time fallback. Code imports `react`. A
`Bun.build` plugin points `react`/`react-dom` imports, including those inside dependencies, at
`preact/compat`, and `UI_RUNTIME=react` builds against real React. *Verified 2026-12-21: React
Flow nodes, edges, clicking, dragging and a cmdk palette work identically on both.*

| Concern | Library |
|---|---|
| Graph rendering, sub-flows (nested nodes), handles | `@xyflow/react` |
| Layout (hierarchical, orthogonal edges) | `elkjs` in a web worker |
| State | `zustand` |
| Storage | `dexie` |
| Schemas / import validation | `zod` |
| Command palette + search | `cmdk` + `minisearch` |
| Markdown | `marked` (display) + textarea (edit) |
| IDs | `ulid` |
| Tests | `bun:test`, `fast-check`; Playwright smoke tests on both runtimes |

**Code layout**
```
src/
  model/     types, zod schemas, rule checks (§3.1)
  view/      pure projection: (workspace, viewState) → drawn nodes + projected edges (§4)
  storage/   Repository, Dexie implementation, export/import
  ui/        graph, outline, inspector, palette, popovers
```

**The projection is the core**, and it is a pure function:

```ts
interface ViewState { depth: number | "all"; focusId?: ID; expanded: Set<ID>; collapsed: Set<ID>;
                      selectedId?: ID; revealEdge?: { fromId: ID; toId: ID }; hiddenTypes: Set<string> }
// Viewport (pan, zoom, minimap on/off) lives in the UI layer, not in the projection.

interface DrawnNode { id: ID; parentDrawnId?: ID; mode: "expanded" | "collapsed" | "leaf";
                      childCounts: Record<string, number>; internalEdgeCount: number }
interface DrawnEdge { fromId: ID; toId: ID; underlying: ID[]; direct: boolean }

function project(ws: WorkspaceData, view: ViewState): { nodes: DrawnNode[]; edges: DrawnEdge[] }
```

It is unit- and property-tested. Example properties:
- every underlying edge appears in exactly one drawn edge, or is counted as internal;
- at depth "all" every edge is direct;
- raising the depth never merges edges that were separate;
- revealing a rolled-up edge draws each of its underlying edges as a direct edge, and draws no
  node that is not an end of one of them or an ancestor of such an end.

It is recomputed in full on each change, which is fine at the expected size (a few thousand
nodes).

## 9. Screens (see the mockups)

1. **Depth 1**: SAVU, cmapi and Payments API as collapsed cards, each with its description. Rolled-up edges: `4 deps` to
   cmapi, `1 dep` to Payments API. Outline left, inspector right.
2. **Depth 2**: the same graph with each node opened one level, like the original sketch:
   containers with features and endpoints, and edges between them.
3. **Depth 3, focused on Contract overview**: its parts, and only the cmapi and Payments API
   nodes they touch, including a field inside an endpoint.
4. **Edge reveal**: SAVU → cmapi clicked. Both ends open just enough to show the four
   numbered edges and the exact nodes they connect. Payments API is dimmed.
5. **Creating**: the new-node popover inside cmapi, and adding a dependency from the inspector by
   search, with "create and link" for a node that doesn't exist yet.
6. **Many top-level nodes**: 32 top-level nodes at 80 %, each with a one-line description, panned so part of the graph is off
   screen. cmapi is selected, its four users and one dependency are highlighted, and the rest is
   dimmed. The minimap, zoom control and type filter chips are shown.

## 10. Milestones

1. **M1 Model & storage:** types, rules, Dexie repository, workspaces, export/import, tests.
2. **M2 Projection:** depth, roll-up, focus, plus property tests. This is the heart of the MVP.
3. **M3 Graph UI:** React Flow sub-flows + ELK layout, expand/collapse, drill-in, selection and
   highlighting, edge reveal, inspector, pan/zoom controls, minimap, semantic zoom, type filter.
4. **M4 Editing & finding:** new-node popover, drag-to-link, `L` link, outline drag-and-drop,
   Ctrl+K palette, undo/redo.

## 11. Later (from v0.4, built on this model)

These all become **optional attributes on nodes or edges**, with roll-ups that reuse the §4.2
projection:

- **Edge attributes:** severity (critical/major/minor) and mockable (yes/no).
- **Availability per environment** on nodes (dev/test/staging/prod), with ETAs.
- **Readiness:** buildable % and integrated % per node, release verdicts and blocker lists. The
  feature-to-feature dependency rules from v0.3 apply, since edges can already connect features.
- **Forecasts and a timeline** from ETAs; a what-if date.
- **OpenAPI import:** pick the endpoints you use, and they become child nodes of the service;
  re-import shows what changed.
- **Sample responses** on endpoint and field nodes.
- **Jira keys** on nodes, and a Jira view.
- **Custom fields** per type label, and manual layout pinning.

## 12. Open questions

1. **Edge labels:** keep them free text (default "depends on"), or fix one relation type for the
   MVP?
2. **Internal dependencies:** when Billing depends on Contract overview inside SAVU, and SAVU is
   collapsed, is a count badge on SAVU enough?
3. **Home node:** should the app open focused on the home node (e.g. SAVU), or always at the
   top level?
