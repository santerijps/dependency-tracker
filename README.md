# Dependency Tracker

A map of any system: its parts, on the levels you choose, and the relationships between them. _contains_,
_depends on_ and _relates to_ are built in, and you can add your own with rules. See what is blocked and why, down
to the exact link, also when it is out of sight.

- Spec: [docs/spec.md](docs/spec.md)
- Designs: [docs/design/index.html](docs/design/index.html)
- User flows and how to verify them: [VERIFY.md](VERIFY.md)

## Keyboard

Press `?` in the app for the full list.

| Keys                         | What it does                                   |
| ---------------------------- | ---------------------------------------------- |
| `/` or `Ctrl/⌘+K`            | Search every node and command                  |
| `Ctrl/⌘+Shift+P` or `>`      | Run a command                                  |
| `Tab`, then arrow keys       | Move between nodes                             |
| `Enter`                      | Select a node or line; again opens the node    |
| `O`                          | Show only this node and what it is linked to   |
| `N` / `L`                    | New node / link mode                           |
| `L`, then `1` to `9`         | Link with that relationship                    |
| `\` / `F`                    | Hide the side panel / the toolbar and controls |
| `T`                          | Edit levels, types and relationships           |
| `C`                          | Back to the top level                          |
| `Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z` | Undo, redo                                     |

## Let an AI agent make the graph

An AI agent can collect information from any source and write a workspace file for you to import.

1. In the app, choose _Copy instructions for AI_ in the workspace menu and paste them to the agent.
   They are also in [docs/agent-guide.md](docs/agent-guide.md).
2. The agent writes a JSON file and checks it with `bun run check-workspace <file>`. The deployed
   app also serves the checker as one file for Node, `check-workspace.mjs`.
3. Import the file. If anything would be dropped or hidden, the app lists it first, and you can copy the
   list back to the agent.

To update a graph, export it and give the file to the agent. An import always creates a new workspace.

## Develop

Needs [Bun](https://bun.com) 1.5 or later.

```bash
bun install
```

```bash
bun run dev
```

| Command                          | What it does                                                   |
| -------------------------------- | -------------------------------------------------------------- |
| `bun fmt`                        | Format everything                                              |
| `bun lint`                       | Lint                                                           |
| `bun check`                      | Type-check                                                     |
| `bun test`                       | Run the tests in `test/`                                       |
| `bun run build`                  | Production build into `dist/`                                  |
| `bun run check-workspace <file>` | Check a workspace JSON file                                    |
| `bun run verify-ui`              | Drive every user flow in a browser, see [VERIFY.md](VERIFY.md) |

## Deploy

`.github/workflows/pages.yml` checks and builds every push and pull request, and deploys `main`
to GitHub Pages. Set _Settings → Pages → Source_ to _GitHub Actions_ once.
