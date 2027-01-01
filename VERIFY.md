# Verify

How to make sure the app works and looks right. Follow it for **every** change to the app, however
small, before calling it done. It covers new and existing features alike, because a change often breaks
something other than what it was about.

## The steps

1. **Update the flows.** If the change adds or alters something a user can do, update [the list](#user-flows)
   and the flow of the same name in `scripts/verify-ui.mjs`. A new feature without a flow isn't verified.
2. **Run the checks** that CI runs:

    ```bash
    bun fmt --check && bun lint && bun check && bun test
    ```

3. **Run every flow in the browser.** This takes about a minute or two:

    ```bash
    bun run verify-ui
    ```

    While working, name the flows you need: `bun run verify-ui links rules`. Run all of them at the end.

4. **Look at the screenshots** in `verify-output/`, in every view, for every screen that the change can
   affect. Go through [what to look for](#what-to-look-for). The script can't tell that something is ugly.
5. **Try the change by hand** with `bun run dev`, or a short Playwright script, in ways that the flow
   doesn't: odd input, fast typing, undo, a reload, an empty and a crowded workspace.
6. **Fix what you find**, also what was there before the change, and go back to step 2. If you leave
   something, say so. If the script could have found it, add that to `scripts/verify-audit.mjs` or the flow.
7. **Report** what you ran, what you looked at, what you fixed and what you couldn't verify.

Never get to green by loosening an expectation or the audit, unless it was wrong. Say why when you do.

## What the script does

`bun run verify-ui` builds the app and drives the production build in Chromium. Each flow starts in an
empty browser, in three views:

| View                   | Size       | Theme | Touch |
| ---------------------- | ---------- | ----- | ----- |
| `desktop`              | 1440 × 900 | Light | No    |
| `tablet-landscape`     | 1024 × 768 | Light | Yes   |
| `tablet-portrait-dark` | 820 × 1180 | Dark  | Yes   |

A flow fails when something expected doesn't happen, the page logs an error, or a screenshot has a fault
that the audit knows:

- the page, a panel or a dialog scrolls sideways
- text spills out of its box, or is cut off without an ellipsis
- a control is covered by something else, or is smaller than 24 × 24 px
- controls in a row aren't on the same line
- cards overlap, or a line's count covers a card or another count
- a card's text doesn't fit in it, or a line doesn't end at a card
- a button's text is hard to read on its background

It needs Node 22 or later and Playwright with Chromium. Playwright isn't a dependency of the project: Claude Code on the
web has it, and elsewhere `npm install -g playwright && npx playwright install chromium` with
`NODE_PATH=$(npm root -g)` set.

GitHub Actions runs it too, on every push (`.github/workflows/verify-ui.yml`), and keeps the screenshots for a week as
a download on the run's page. It is separate from the deployment, which doesn't wait for it: a red run on
`main` means that a broken app may be live.

## What to look for

- **Alignment:** edges, baselines and columns line up, and so do icons with their text.
- **Overflow:** long names, words without spaces and many items are wrapped or cut off with an ellipsis, and
  the full text can be seen somewhere.
- **Overlap:** nothing important is under the side panel, a message, the zoom controls or a label.
- **Spacing:** equal things have equal gaps. Nothing is squeezed, stretched or oddly empty.
- **Lines:** they touch the cards they join, arrowheads point at them, and no two lie on top of one another.
- **States:** hover, focus, selected, disabled, empty, error and loading all look intended. Focus is visible.
- **Themes:** text and borders are readable in light and dark.
- **Position:** what was just made, found or revealed is in view.
- **Movement:** nothing jumps or flickers when a node opens, a panel opens or text is typed.

## User flows

The names are those in `scripts/verify-ui.mjs`. How each feature should behave is in
[docs/spec.md](docs/spec.md).

| Flow              | What the user does, and what must happen                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `first-run`       | Opens the app for the first time, sees the start card and adds a node. It is in view, and its name has focus.                                                                                                                                                                               |
| `nodes`           | Adds a node and one inside it, gives that a second home by searching, and is told why a node can't go inside itself. Deletes a node (the dialog lists what goes and what stays), undoes it, and removes a home.                                                                             |
| `map`             | Opens and closes nodes, which stay in place, shows a hidden level with its strip, zooms, goes back to the top level and undoes that.                                                                                                                                                        |
| `filters`         | Chooses levels, types, relationships and lines in the menus, searches in one, clears the filters. Hidden ends give dashed lines.                                                                                                                                                            |
| `views`           | Uses a saved view, saves one, renames, updates and deletes.                                                                                                                                                                                                                                 |
| `show-only`       | Shows only one node and what it is linked to, by key, double-click, side panel and search, adds another, and goes back.                                                                                                                                                                     |
| `peek`            | Sees all properties of a node by hovering over it (mouse) or with its info button.                                                                                                                                                                                                          |
| `links`           | Links two nodes in link mode and by dragging from a node's dot, adds a note, turns the link around, changes its relationship, cancels with Esc, and deletes a link. Chooses the relationship by number and in the list.                                                                     |
| `link-panel`      | Selects a dashed line, sees the link behind it and shows both ends: only the nodes needed open, and both are in view. Refines a rough link. Selects a line that stands for several links.                                                                                                   |
| `levels`          | Adds a level, moves it with buttons, keyboard and dragging, moves types, deletes a level, and sees the map follow.                                                                                                                                                                          |
| `relationships`   | Makes "deploys after" with allowed types, a rule and no circles. It blocks until the rule matches, refuses a circle and says where it can't be used. Deletes it.                                                                                                                            |
| `types`           | Makes a type with a property of every kind and a status, makes it a default type, and fills in a node. Invalid values are explained and not saved. A new status starts with "Not started", "In progress" and "Done".                                                                        |
| `several-types`   | Gives a node a second type, puts it first so that it gives the status, and removes it.                                                                                                                                                                                                      |
| `status`          | Changes a status. What depends on the node becomes blocked, and the bar below counts it. The status of a node follows what it contains, at every level, and can't be set to anything else. It says how much of that is done and started. Its own status is back once nothing in it has one. |
| `progress`        | Opens the list of what is done and started in a node, from its card and from the side panel. Filters and searches it, visits its nodes while it stays open, and opens the details of one.                                                                                                   |
| `rules`           | Reads the rules of a link and which one decides, adds one with a nested group, reorders and deletes.                                                                                                                                                                                        |
| `undo`            | Undoes and redoes an edit.                                                                                                                                                                                                                                                                  |
| `search`          | Searches, sees results or that there are none, and goes to a hidden node, which is revealed and in view.                                                                                                                                                                                    |
| `commands`        | Runs commands with the keyboard alone: makes levels, types, properties, nodes, relationships and links, edits and deletes them. Goes back a question, is told what can't be chosen and why, ticks types, and changes what the map shows.                                                    |
| `workspaces`      | Creates, renames, duplicates, deletes and switches workspaces. Esc closes the menu and nothing else.                                                                                                                                                                                        |
| `persistence`     | Reloads the page. Edits and open nodes are still there.                                                                                                                                                                                                                                     |
| `blocked-storage` | Uses a browser that refuses storage. A banner says that nothing is saved, and offers an export.                                                                                                                                                                                             |
| `import-export`   | Exports a workspace and imports it again. Imports a file with problems (they are listed first) and one that isn't JSON. Copies the instructions for AI.                                                                                                                                     |
| `upgrade`         | Imports a file of version 2, and opens a workspace that was saved by it. Levels are suggested, the same nodes are blocked, and the old copy can be exported and deleted.                                                                                                                    |
| `openapi`         | Pastes a spec that isn't supported and one that is, checks the preview, imports it, and merges a spec from a file into the same node.                                                                                                                                                       |
| `endpoint`        | Reads an endpoint's spec in the side panel and in the full view, and edits its schemas.                                                                                                                                                                                                     |
| `chrome`          | Hides and shows the side panel and the toolbar, and opens the list of shortcuts.                                                                                                                                                                                                            |
| `keyboard`        | Moves between nodes with the arrow keys, selects and opens with Enter, goes back to the top level, clears with Esc, and adds a node with N and types its name at once: no letter of it runs a shortcut. Opens a line with Enter.                                                            |
| `awkward-content` | Uses a workspace full of very long names, words that can't wrap, 15 levels, invalid values, a circle and nodes without a name or type, in every kind of screen.                                                                                                                             |
| `crowded`         | Uses 2,000 nodes on 14 levels: opens, chooses levels, shows only one, and is asked before all are drawn. The menus and the Model dialog stay usable.                                                                                                                                        |

### Not covered by the script

Check these by hand when a change can affect them:

- Pinch zoom and scrolling on a real tablet.
- Dropping a file on the OpenAPI dialog.
- Safari and Firefox.
- A screen reader.
- Speed with about 2,000 nodes: `crowded` uses them, but doesn't measure.
- `prefers-reduced-motion`.
