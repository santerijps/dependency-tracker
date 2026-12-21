# Dependency Tracker — Product & Technical Spec (draft v0.4)

> A living, developer-owned model of **what my app needs from the ecosystem**, and a calculator
> that answers **what can be built now, what can ship now, and what exactly we are waiting on**.

Status: draft · Audience: developers · Author/maintainer: single developer (for now)

---

## 1. Problem

1. **"Blocked" is binary and coarse.** A Jira feature gets marked *blocked* when 10% of it depends on
   something missing. The other 90% could be built.
2. **"Can't build" and "can't ship" are conflated.** A missing dependency that can be mocked blocks
   release, not development. Jira has one word for both.
3. **Not all blockers are equal.** A missing translation is not a missing payment service.
4. **There is no consumer-side view of the ecosystem.** Vendor docs describe everything a service
   offers. Nobody records what *our app* actually uses: which endpoints, which response fields, in
   which part of which feature, in which environment, and what the data looks like right now.

## 2. Goals and non-goals

### Goals
- G1. Be the developer's **source of truth** for how an app integrates with its dependencies, down
  to endpoint and response-field level.
- G2. **Calculate** (never hand-enter) the readiness of every feature: *buildable %*, *integrated %*,
  release verdict, and the blocker list by severity, **per environment**.
- G3. **Forecast** when features become buildable, releasable and fully integrated from dependency ETAs.
- G4. Show **impact**: when a dependency changes or disappears, show which feature parts are hit.
- G5. Be **visual and fast**: graph-first, keyboard-driven search, quick inline editing.
- G6. Run **entirely in the browser** with export/import of workspaces.

### Non-goals (v1)
- Ticketing, bug tracking, sprints, assignment, estimates.
- Multi-user editing, auth, permissions.
- Two-way Jira sync (only links to Jira, see §6).
- Live monitoring of services. Sample responses are captured, not continuously polled.
- Reverse view for provider teams (the model supports it, but there is no UI for it in v1).

### Users
One developer who creates and maintains all nodes and links. Workspace size: **dozens to 100+
systems/capabilities**, hundreds of feature parts, possibly low thousands of field-level nodes.

---

## 3. Core concepts

The model has three layers:

| Layer | What | Examples |
|---|---|---|
| **Definitions** | Workspace schema: node types, custom fields, environments, severities | "API Service", "REST Endpoint", `test`, `prod` |
| **Things** | The ecosystem and the app: nodes in a part-of tree, connected by dependency links | SAVU, cmapi, `GET /contracts`, `contract.status`, "Contract overview" |
| **Context** | Non-graph entities attached to things | Owners/teams, sample responses, external refs (Jira) |

### 3.1 Node kinds (fixed) and node types (user-defined)

The readiness engine understands exactly **three kinds**. Every user-defined **type** belongs to one
kind. That keeps custom types flexible without making the calculation ambiguous.

| Kind | Meaning | Typical types (presets) |
|---|---|---|
| **System** | Something deployed and owned. It can consume, provide, or both. | Frontend App, Full-stack App, Backend Service, Third-party API, Database, Message Broker |
| **Capability** | Something a system **provides** that others can depend on. Has availability per environment. | REST Endpoint, Response Field, Event/Topic, GraphQL Operation, Translation Key, Feature Flag, DB Table |
| **Feature** | Something an app **needs to do**. Nested into sub-features and parts. Has dependencies. | Feature, Sub-feature, Part (or just "Feature", nested freely) |

**Answer to "should app and service be one node?"** Yes, at the kind level: both are **System**.
"App" and "Service" are types. A system's role is derived, not declared:
- **consumer** if it has feature descendants with dependencies
- **provider** if it has capability descendants
- **both** for full-stack apps and BFFs

Work is **not** a kind in v1. See §6.

### 3.2 The part-of tree

Every node except a root system has **at most one parent** (`parentId`). Allowed nesting:

```
System
 ├─ System             (sub-system, e.g. a module or a micro-frontend)
 ├─ Capability
 │   └─ Capability     (endpoint → response field → nested field)
 └─ Feature
     └─ Feature        (feature → sub-feature → part, any depth)
```

Nodes may also exist **unparented** (e.g. a capability sketched before its system is known). They
show up in an "Unsorted" bucket.

### 3.3 Dependency links (the important part)

A **dependency** is a directed edge: *consumer depends on provider*.

- **from:** a Feature node (any depth), or a System/Capability (provider chain, see below)
- **to:** a Capability or System node (any depth), or **another Feature** (feature dependency,
  e.g. "Cancel contract" needs "Authentication"; see §4.7)

**Severity and mockability live on the link, not on the target node.** The same endpoint can be
critical for checkout and trivial for a greeting banner.

| Link attribute | Type | Notes |
|---|---|---|
| `severity` | `critical` \| `major` \| `minor` | Drives the **release** verdict |
| `mockable` | boolean | Drives the **build** verdict |
| `description` | markdown | Why this is needed and how it's used |
| `usage` | optional text | e.g. "rendered in status badge", "used to filter list" |

**Granularity is optional and refinable.** You can start coarse with `Contracts (feature) → cmapi`
(a feature linked to a whole system) and later refine it to `Contract list → GET /contracts` and
`Status badge → contract.status`. A link to a coarse target uses the coarse target's availability.
When you add finer links under a coarse one, the UI offers to delete the coarse link, so the same
need isn't counted twice.

**System → system links from an app** (e.g. `SAVU → cmapi` with no feature yet) are
**integration declarations**. They draw the edge in the graph and take part in impact traversal,
but they **do not feed readiness**. Only links from feature nodes count. The graph flags an app's
integration declaration that has no feature links under it as *not yet mapped*.

**Inheritance down the feature tree ("dependencies trickle down"):** a link declared on a feature
applies to **all of its descendant parts**. A link declared on a part applies to that part only.

**Duplicate effective links:** if a part ends up with several effective links to the same target
(its own plus inherited ones), they merge into one: the **worst severity** wins, and `mockable` is
true only if **all** of them are mockable.

**Feature dependencies** (feature → feature) can point to any feature, also in another app, except
the source's own ancestors or descendants (the part-of tree already covers those). Their effect is
calculated in §4.7.

**Provider chains** (cmapi → CustomerDB): Systems and capabilities can depend on other systems and
capabilities. In v1 these chains are **documentation plus impact traversal**: they are used for path
highlighting and "what is affected if X breaks". Availability is **not** derived through them;
availability is always entered on the capability itself.

### 3.4 Environments

The workspace defines an ordered list of environments, default `dev`, `test`, `staging`, `prod`.

- Systems can have per-environment **base URLs** (inheritable).
- Capabilities have **availability per environment** (§3.5).
- The UI always has an **evaluation environment** selected (header switch). All readiness numbers
  are computed for that environment.

### 3.5 Availability (per capability, per environment)

```
availability[envId] = {
  status: "available" | "unavailable" | "unknown",
  expectedBy?: date,        // promise / ETA from the provider
  note?: markdown,          // "only behind feature flag", "returns 501 in test"
  updatedAt: datetime
}
```

Availability can be set on **systems and capabilities**.

**Resolution** for node `N` in environment `E`:
1. If **any ancestor** is explicitly `unavailable` in `E`, `N` is unavailable (a system that is down
   takes all its endpoints with it). Its `expectedBy` is the later of its own and that ancestor's.
2. Otherwise, `N`'s own entry is used if it has one.
3. Otherwise, the entry is inherited from the nearest ancestor that has one (field → endpoint →
   system).
4. If nothing is found, the status is `unknown`. `unknown` counts as not available and is flagged in
   the UI as *needs verification*.

Because of rule 3, a new endpoint under an available system reads as available until you say
otherwise. Capabilities created by OpenAPI import therefore get an explicit `unknown` for every
environment, and the inspector always shows whether a status is set on the node or inherited.

### 3.6 Owners

Owners (teams or vendors) are a **separate entity, not graph nodes**, so the graph stays readable.

```
Owner { id, name, kind: "team" | "vendor" | "person",
        contacts: [{ name, role?, email?, chat? }], links: [{ label, url }], description }
```

Nodes reference `ownerId`. The owner is inherited down the part-of tree, and the graph can be
filtered by owner.

### 3.7 Sample responses ("what does it currently respond with")

These are captured snapshots, not monitoring.

```
Sample { id, capabilityId, envId, capturedAt, source: "manual" | "fetch",
         request?: { method, url, headers? }, status: number, body: string (JSON), note? }
```

- Paste a response manually, or use **Fetch** for capabilities with an env base URL. Fetch is
  best-effort: browser CORS and auth will often prevent it, so manual paste is the main path.
- **Response Field** capabilities have a `jsonPath`, absolute from the response body root of the
  parent endpoint's success response (e.g. `$.items[*].status`). The inspector shows the field's current value
  in the latest sample per environment ("`contract.status` = `"ACTIVE"` in test, captured 3 days
  ago").
- The UI flags samples older than a configurable age (default 30 days) as stale.

### 3.8 Custom fields and inheritance

Node types define custom fields:

```
FieldDef { key, label, type: "text" | "markdown" | "number" | "boolean" | "date" | "url"
                                | "select" | "multiselect",
           options?: string[], required?: boolean, inheritable?: boolean }
```

- Required on every node: **type** and **name**. `description` (markdown) is always available and
  always optional. This applies to links, owners and samples too.
- `inheritable` fields resolve from the nearest ancestor when unset. Examples: base URL, auth
  method, owner, API version, docs link.
- The inspector shows inherited values greyed out with their source ("from cmapi").

---

## 4. Readiness engine

Everything here is **derived**. Nothing is stored except inputs. All values are computed for one
**evaluation environment** `E` and one **evaluation date** `D` (default: today).

### 4.1 Link state

For each effective link `L` of a feature part `P` (its own links plus links inherited from
ancestor features), with target availability `A = resolve(L.to, E)`:

| Condition | Link state |
|---|---|
| `A.status == available` | **satisfied** |
| not available, `L.mockable` | **mocked** |
| not available, not mockable | **blocked** |

### 4.2 Two axes per feature part (leaf)

- **Build axis (mockability):** a part is *buildable* if it has **no blocked links**.
- **Integration axis:** a part is *integrated* if **all links are satisfied** (it runs on real
  dependencies in `E`).
- **Release axis (severity):** see the release verdict in §4.3. Severity decides whether missing
  integration stops a release.

A leaf with **no effective links** counts as buildable and integrated, but is marked
*no dependencies declared*. This keeps "has no dependencies" visibly apart from "not analysed yet".
Setting `depsReviewed: true` on the node clears the marker.

### 4.3 Feature rollup

Each feature node has a `weight` (default 1): its share **among its siblings**. Percentages roll up
recursively, so adding parts to one sub-feature doesn't shift the share of its siblings:

```
buildable(leaf)  = 1 if buildable else 0
buildable(F)     = Σ w(c) · buildable(c) / Σ w(c)   over children c of F
integrated(...)  = the same with the integration axis
```

For any feature node `F` (and for an app: the weighted rollup of its top-level features):

| Output | Definition |
|---|---|
| **Buildable %** | `buildable(F)`: the share that can be built today, with mocks where allowed |
| **Integrated %** | `integrated(F)`: the share that runs on real dependencies |
| **Blocker counts** | Distinct **targets** of unsatisfied links under `F`, each counted once at its worst severity: "1 critical · 3 major · 2 minor missing" |
| **Release verdict** | Worst severity among unsatisfied links: `critical` → **Release-blocked**; `major` → **At risk**; `minor` only → **Shippable with gaps**; none → **Complete** |
| **Build verdict** | Buildable % = 100 → **Buildable**; > 0 → **Partly buildable**; 0 → **Build-blocked** |

**Severity never changes the percentages.** Percentages measure share of the feature (by weight);
severity drives only the release verdict, the blocker counts and the release forecast.

The UI shows this as the headline, never as a single "blocked" flag:

> **Contract overview** · test · buildable **67%** · integrated **50%** · Release-blocked
> · 1 critical (not mockable) · 1 minor (mocked)

### 4.4 Forecast (time)

For `F` in `E`, each forecast is max(`expectedBy`) over the targets of a set of unsatisfied links:

| Forecast | Links considered |
|---|---|
| **Buildable-by** | blocked (non-mockable) links |
| **Releasable-by** (verdict reaches *Shippable with gaps* or better) | critical and major links |
| **Fully integrated-by** | all unsatisfied links |

- If any relevant target has no `expectedBy`, the forecast is **unknown** and lists the missing ETAs.
- **Overdue ETAs** (`expectedBy` < today while still unavailable) are flagged. Overdue ETAs make the
  forecast **unknown**, because the promise was broken.
- **What-if date:** setting `D` to a **future** date treats an availability as available when
  `today < expectedBy ≤ D`. Overdue ETAs are never treated as met. With `D` = today (the default),
  nothing is assumed. Scrubbing `D` along the timeline shows readiness grow.

### 4.5 Impact analysis ("updates trickle down")

The engine supports reverse traversal from any capability, system or feature:

- Which links, feature parts, features and apps depend on it, directly, through feature
  dependencies, or through provider chains?
- How does readiness change if it becomes unavailable or available? (Preview before saving.)

Triggered automatically by:
- a change to an availability status
- an OpenAPI re-import diff that removes or changes a capability in use (§7)
- deleting a node that has incoming links (blocking confirm dialog listing the impact)

Every change is written to a **change log** (`ChangeEvent { at, nodeId, field, from, to }`). The
log feeds an "Impacted since last visit" feed.

### 4.6 Worked example

SAVU · feature **Contract overview** (Jira `PROJ-412`) · environment `test`

| Part | Weight | Link → target | Severity | Mockable | Target in test | Link state |
|---|---|---|---|---|---|---|
| Contract list | 3 | `GET /contracts` (cmapi) | critical | yes | available | satisfied |
| Status badge | 1 | `contract.status` field | minor | yes | unavailable, ETA 2027-01-15 | mocked |
| Cancel contract | 2 | `POST /contracts/{id}/cancel` | critical | no | unavailable, ETA 2027-02-01 | blocked |

- Buildable = (3+1)/6 = **67%** · Integrated = 3/6 = **50%**
- Release verdict: **Release-blocked** (1 critical) · blockers: 1 critical, 0 major, 1 minor
- Buildable-by **2027-02-01** · Releasable-by **2027-02-01** · Fully integrated-by **2027-02-01**
  (the minor status field, due 2027-01-15, does not move the release date)
- Jira says `PROJ-412: Blocked`. The tool says: two thirds can be built today. The cancel flow
  waits on cmapi's cancel endpoint in test (owner: Team Contracts, ETA 2027-02-01).

### 4.7 Feature dependencies

A link `L` from feature `F` to feature `T` means "F needs all of T". It is **expanded into derived
links**: for every **unsatisfied** effective link `R` anywhere under `T` (recursively, including
T's own feature dependencies), `F` gets a derived link to `R`'s target with:

| Attribute | Derived value | Why |
|---|---|---|
| `severity` | the **less severe** of `L.severity` and `R.severity` | A minor gap inside Authentication must not release-block Cancel just because Cancel needs Authentication critically, and a critical gap in T can't matter more to F than F's need for T |
| `mockable` | `L.mockable` **or** `R.mockable` | If F can mock T as a whole, every gap in T is mockable for F. Otherwise F can build on top of T only where T itself runs on mocks |
| `via` | the chain of feature links | Shown in the UI: "`POST /refresh` (via Authentication)" |

After expansion, all of §4.1–§4.4 apply unchanged: merging duplicates, link states, rollups,
counting blockers by distinct target, and forecasts (derived links point at capabilities, so their
ETAs feed the forecast). A feature dependency whose target is fully integrated adds nothing.
Implementation status (`implStatus`) of `T` is not considered in v1.

**Need only part of a feature?** Link to the specific sub-feature or part (e.g. "Authentication ›
Login") instead of the whole feature.

**Cycles:** creating a feature link that would close a cycle (F → … → F, through feature links or
the part-of tree) is **refused** in the editor, showing the cycle. On import, links in a cycle are
kept but flagged as errors and **ignored** in calculations until the cycle is fixed.

**Example (continuing §4.6):** *Cancel contract* also needs **Authentication** (critical, not
mockable). Under Authentication, *Login* → identity `POST /token` is available in test, and
*Session refresh* → `POST /refresh` is unavailable in test (major, mockable, ETA 2027-01-20).
Cancel contract gets a derived link to `POST /refresh`: severity min(critical, major) = **major**,
mockable = no or yes = **yes**, so it is *mocked*. The percentages don't change (Cancel was already
blocked by its own endpoint), and the blockers become **1 critical · 1 major · 1 minor**, with
`POST /refresh` listed "via Authentication".

---

## 5. Data model (TypeScript sketch)

```ts
type ID = string; // ULID

interface Workspace {
  id: ID; name: string; description?: string;
  schemaVersion: number;
  environments: { id: ID; name: string; order: number }[];
  defaultPovSystemId?: ID;          // "my default app"
  defaultEnvId?: ID;
  staleSampleDays: number;          // default 30
}

type Kind = "system" | "capability" | "feature";

interface NodeType {
  id: ID; workspaceId: ID; kind: Kind; name: string;
  icon?: string; color?: string;
  fields: FieldDef[];
  // capability subtypes with engine-aware behaviour:
  capabilityRole?: "endpoint" | "field" | "event" | "generic";
}

interface Node {
  id: ID; workspaceId: ID; typeId: ID;
  name: string; description?: string;   // markdown
  parentId?: ID;
  ownerId?: ID;
  weight?: number;                       // features only, default 1
  fields: Record<string, unknown>;       // custom field values
  externalRefs: ExternalRef[];           // Jira, docs, repos…
  tags: string[];
  depsReviewed?: boolean;                // features only, §4.2
  // system + capability
  availability?: Record<ID /*envId*/, Availability>;
  // capability-only
  endpoint?: { method: string; path: string; operationId?: string; specId?: ID };
  field?: { jsonPath: string; dataType?: string; example?: unknown };
  // system-only
  envBaseUrls?: Record<ID, string>;
  createdAt: string; updatedAt: string;
}

interface Dependency {
  id: ID; workspaceId: ID;
  fromId: ID; toId: ID;
  severity: "critical" | "major" | "minor";
  mockable: boolean;
  description?: string; usage?: string;
  createdAt: string; updatedAt: string;
}

interface ExternalRef { system: "jira" | "url"; key?: string; url: string; label?: string }

interface Owner { /* §3.6 */ }
interface Sample { /* §3.7 */ }
interface ApiSpec { id: ID; systemId: ID; source: "url" | "file"; location?: string;
                    version?: string; importedAt: string; raw: string /* stored for diffing */ }
interface ChangeEvent { id: ID; at: string; nodeId?: ID; dependencyId?: ID;
                        field: string; from: unknown; to: unknown }
```

Validation rules:
- `Dependency.fromId` must be a feature, or a system/capability (provider chain).
- `Dependency.toId` must be a system or capability, or a feature when `fromId` is a feature.
- A feature link may not target the source's own ancestor or descendant, and may not close a cycle
  (§4.7).
- The part-of tree is acyclic, and kinds may nest only as in §3.2.
- A cycle in provider chains is allowed but highlighted as a warning.

---

## 6. Work: two options

The pain point is how Jira represents work, not a missing place to store work. Two options were
explored.

### Option A — No work entity; readiness on feature parts, Jira as references (**recommended**)

- Feature nodes carry `externalRefs` with Jira keys (many-to-many: a part can reference several
  tickets, and a ticket can be referenced by many parts).
- Optional per-part `implStatus: "not started" | "in progress" | "done"`. This is a separate
  dimension from dependency readiness, and it is not required.
- Jira refs are **inherited down the feature tree**: a ref on a feature covers all of its parts.
- **Jira view (derived):** group features by Jira key. A key's rollup is the weighted §4.3 rollup
  over the topmost features that reference it, plus the merged blocker list. This
  directly produces "PROJ-412 is marked Blocked; actually 67% buildable, 1 critical blocker".
- **Pros:** smallest model; nothing duplicated from Jira; the feature tree stays the stable spine of
  the documentation; it directly addresses the original pain.
- **Cons:** cannot model work that spans parts as its own thing (e.g. "build cmapi adapter"); no
  work-level notes or estimates.

### Option B — Lightweight Work entity linked to Jira

- `Work { id, title, jiraKey?, url?, status (manual), description }`, connected by `implements`
  edges to one or more feature parts. Work appears in the graph as a fourth node kind.
- Readiness of a work item = rollup over the parts it implements.
- **Pros:** can model cross-cutting technical work (adapters, mocks to build, migrations) and
  "which work is affected by blocker X".
- **Cons:** duplicates Jira; manual status drifts from Jira without sync; more graph noise; pulls
  the tool toward being a tracker, which is explicitly not the goal.

### Decision

Ship **Option A** in v1. The data model leaves room for B: `externalRefs` already exist, and B's
`implements` edges can be added later without migrating features. Revisit B if work that is not a
feature part keeps coming up (e.g. "build a mock server for cmapi").

---

## 7. OpenAPI import

1. On a System node, choose **Import OpenAPI** and give a file upload (always works) or a URL
   (subject to CORS). JSON and YAML, OpenAPI 3.x and Swagger 2.0.
2. A **picker** lists all operations, grouped by tag, with search. Select **only the endpoints you
   actually use**. Each becomes an Endpoint capability (`method`, `path`, `operationId`).
3. For each selected endpoint you can optionally expand its response schema and pick the
   **fields** you use. These become Response Field capabilities with a `jsonPath` and `dataType`.
4. The raw spec is stored (`ApiSpec`) for diffing.

**Re-import / diff:** importing a new version of the same spec produces a report:
- operations that are **in use** and **removed** or changed (path, method, response schema)
- **fields in use** that were removed or changed type
- new operations (informational only)

Each in-use change shows its impact (§4.5) and offers actions: mark the capability unavailable in an
environment, re-map it to the new operation, or dismiss.

---

## 8. UX

### 8.1 Startup and context
- **Workspace switcher**, with a remembered last workspace.
- **POV system:** the first screen asks you to pick an app. "Set as default" skips this next time.
- The **header** always shows workspace · POV app · evaluation env · evaluation date (what-if).

### 8.2 Views

| View | Purpose |
|---|---|
| **Graph** (default) | POV app at the centre; the systems it depends on around it. Arrows point **consumer → provider**. |
| **Integration focus** | Pick two systems (e.g. *SAVU × cmapi*): a two-column view of SAVU feature parts ↔ cmapi capabilities. Answers "where in SAVU is cmapi data used". |
| **Readiness** | The POV app's feature tree as rows with buildable/integrated bars, verdicts and blocker counts. Can switch to a **Jira grouping**. |
| **Blockers** | Unsatisfied links grouped by **target**: what we're waiting on, owner/contact, ETA, and how many feature parts and how much weight each one blocks. Sorted by impact. |
| **Timeline** | Capability ETAs on a time axis, with the forecast buildable/integrated curve for the app or a selected feature. Scrubbing sets the what-if date. |
| **Inspector** (side panel, every view) | Edit name, type, description, custom fields (with inherited values), owner, availability grid (env × status/ETA), samples, incoming/outgoing links, readiness. |

### 8.3 Graph behaviour
- **Semantic zoom / expand levels:**
  L0 system ↔ system (aggregated edges) → L1 feature ↔ endpoint → L2 part ↔ field.
  Click a system or feature to expand it in place.
- **Aggregated edges** show a count badge and the colour of their worst state.
- **Colour code:** green = satisfied, amber = mocked, red = blocked, grey = unknown. Line style:
  solid = feature → capability/system, dotted = feature → feature, dashed = provider chain.
- **Path highlight:** selecting a node highlights every path from the POV app through it to the
  root providers, and dims everything else.
- **Filters:** by system, owner, severity, link state, tag, and "only unsatisfied".
- **Saved views:** a named combination of POV, focus systems, filters, expand level and pinned
  layout (e.g. "SAVU × cmapi, unsatisfied only"). Views open in tabs, so several graphs can be kept
  side by side.
- **Layout:** layered (left-to-right: app → services → their providers), with manual pinning saved
  per view.

### 8.4 Keyboard-first
- `/` or `Ctrl+K`: **command palette**. Real-time fuzzy search over nodes (name, type, path,
  endpoint path, jsonPath, Jira key, owner). Enter focuses the node in the current view. It also
  holds actions: create node, switch env/workspace/POV, import spec, export.
- `n`: new node (type picker, parent defaults to the selection)
- `l`: link from the selection (pick target in the palette, then severity/mockable inline)
- `e`: edit in the inspector · `Del`: delete (with impact confirm) · `Esc`: clear focus
- In the graph, dragging from one node's handle to another creates a link.

### 8.5 Workspace bootstrapping
New workspace wizard:
1. Name and environments (prefilled `dev, test, staging, prod`).
2. **Choose a type preset:** "Web app + REST APIs" (default), "Microservices + events", or
   "Blank". Types can be edited and added inline.
3. **Quick seed:** for each system type, type names one per line ("Customer Data API", "cmapi",
   "Payment Gateway") to create nodes immediately.
4. Pick the POV app (or create it).

Types, fields and environments stay editable afterwards. Deleting a type that is in use requires
re-typing or deleting its nodes.

---

## 9. Storage, import/export

- **Browser-first, no backend.** IndexedDB (via Dexie) behind a `Repository` interface, so a server
  backend can replace it later without touching the engine or the UI.
- **Export:** a single JSON file per workspace:
  `{ format: "dependency-tracker", schemaVersion, exportedAt, workspace, types, nodes,
     dependencies, owners, samples, specs, changeLog? }`.
  The output is **stable and git-friendly**: entities sorted by id, keys sorted, pretty-printed. A
  workspace can then be committed to a repo and diffed in PRs.
- **Import:** as a new workspace, or replace an existing one (with a confirm and an automatic
  pre-import export as backup). The file is validated with a schema (zod). `schemaVersion`
  migrations run on import and on app load.
- A periodic reminder or automatic local backup (download on demand) guards against browser
  storage eviction. Use `navigator.storage.persist()` where supported.

## 10. Technical proposal

### 10.1 Toolchain: Bun 1.5 for everything

| Task | Command | Notes |
|---|---|---|
| Install | `bun install` | Version pinned with `"packageManager": "bun@1.5.0"` |
| Type check | `bun check` | Uses `tsconfig.json`; same errors as `tsc`; `-i` for incremental |
| Lint | `bun lint` (`--fix`, `--type-aware` in CI) | Configured in `bunfig.toml` `[lint]` |
| Format | `bun fmt` (`--check` in CI) | Configured in `bunfig.toml` `[fmt]`; also formats CSS, HTML, JSON, Markdown |
| Test | `bun test` | Engine unit and property tests; UI component tests with happy-dom |
| Dev server | `bun ./src/index.html` | Bun's HTML dev server with hot reload |
| Bundle | `bun run build.ts` (`Bun.build`, HTML entry) | Minified static output in `dist/`; the UI runtime is chosen at build time (§10.2) |

No Vite, ESLint, Prettier, Biome, Vitest or tsc.

### 10.2 UI runtime: Preact, with React as a build-time fallback

- All UI code is written against the **React API** (`import { useState } from "react"`), with
  `@types/react` for types. It never imports `preact` directly.
- **Default build (Preact):** a `Bun.build` plugin resolves every `react`, `react-dom`,
  `react-dom/client` and `react/jsx-runtime` import, including those inside `node_modules`, to
  `preact/compat`. An unknown `react/*` import fails the build instead of silently pulling in React.
- **Fallback build (React):** `UI_RUNTIME=react bun run build.ts` (and the same for dev) skips the
  plugin and uses real React. It's used if a library misbehaves under compat, and CI runs the
  end-to-end smoke tests against **both** builds so the fallback stays working.

**Prototype result (2026-12-21, Bun 1.5.0, Preact 11.3, React 19.3, @xyflow/react 13.1,
cmdk 1.1, zustand 5.1).** A graph with custom nodes, edges, node click, node drag, and a
command palette with filtering and selection worked identically in both builds in Chromium, with no
console errors. Bundle size: Preact **332 KB** (118 KB gzip) vs React **523 KB** (177 KB gzip).

### 10.3 Libraries

| Concern | Choice | Why |
|---|---|---|
| Graph | `@xyflow/react` (React Flow) | Custom nodes and edges, handles for linking; verified on Preact |
| Layout | `elkjs` in a web worker | Layered layout and nested groups (expanding a system in place) |
| App state | `zustand` | Whole workspace in memory, written through to storage |
| Storage | `dexie` (IndexedDB) behind a `Repository` interface | Indexed tables, easy to replace later |
| Schemas | `zod` | One set of definitions for storage, import validation and forms |
| Command palette | `cmdk` + `minisearch` | Fuzzy, field-weighted search; cmdk verified on Preact |
| UI primitives | Radix primitives + Tailwind (shadcn-style, code we own) | To verify on Preact when M1 starts. cmdk already uses Radix and worked. Fallback: Ark UI or hand-built components |
| Forms | `react-hook-form` + zod | Custom fields mean forms are generated at runtime |
| Markdown | `marked` to display; textarea or CodeMirror to edit | Lightweight |
| OpenAPI | `@scalar/openapi-parser` | Works in the browser, resolves `$ref`s, upgrades Swagger 2 |
| JSON paths | `jsonpath-plus` | Field values from sample responses |
| IDs | `ulid` | Sortable by creation time, so exports stay stable |
| Tests | `bun:test` + `fast-check`; Playwright for end-to-end | Property tests for engine invariants |

The engine is the core and must be **pure and fully unit-tested** (resolution, inheritance, rollup,
feature-dependency expansion, forecast, impact).

## 11. Open questions

Decided: feature → feature dependencies are in v1 (§4.7); severity does not affect percentages
(§4.3).

1. **Partial availability:** is `available | unavailable | unknown` enough, or is "available but
   unstable or incomplete" needed?
2. **Mocks as things:** with a yes/no `mockable` flag, the tool doesn't know whether a mock
   *exists*. Is that distinction needed later?
3. **Multiple POV apps** in one workspace: are cross-app views (two apps sharing a service) needed
   early?

## 12. Milestones

1. **M1 Foundation:** data model, IndexedDB repository, workspace wizard with presets, node/type/owner
   CRUD, inspector, command palette, export/import.
2. **M2 Engine:** availability resolution, inheritance, link states, feature-dependency expansion and cycle checks, rollups, verdicts, plus tests.
   Readiness and Blockers views.
3. **M3 Graph:** POV graph, aggregated edges, expand levels, path highlight, filters, link by drag.
4. **M4 OpenAPI:** import and picker, field expansion, re-import diff with impact.
5. **M5 Time:** ETAs, forecast, what-if date, Timeline view, change log and impact feed.
6. **M6 Samples & Jira view:** sample capture (paste/fetch), field values from samples, staleness;
   Jira grouping view.
