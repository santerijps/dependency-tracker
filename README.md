# Dependency Tracker

A visual graph of nested parts and their dependencies. Model any system as nodes linked by
`has` (parent → child) and `requires` (dependent → dependency), and see what is blocked and
why, down to the exact link.

- Spec: [docs/spec.md](docs/spec.md)
- Designs: [docs/design/index.html](docs/design/index.html)
- User flows and how to verify them: [VERIFY.md](VERIFY.md)

## Keyboard

Press `?` in the app for the full list.

| Keys                         | What it does                                   |
| ---------------------------- | ---------------------------------------------- |
| `/` or `Ctrl/⌘+K`            | Search every node, including hidden ones       |
| `Tab`, then arrow keys       | Move between nodes                             |
| `Enter`                      | Select a node; again to expand or collapse it  |
| `N` / `L`                    | New node / link mode                           |
| `\` / `F`                    | Hide the side panel / the toolbar and controls |
| `T`                          | Edit node types                                |
| `C`                          | Collapse all open nodes                        |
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

## Search engines and AI assistants

`src/index.html` holds the title, description, structured data and a summary for visitors without JavaScript.
`public/` holds `robots.txt`, `sitemap.xml` and `llms.txt`, which the build copies into `dist/`. Update them
when what the app does changes. Crawlers read `robots.txt` only at the root of a domain, so on
`santerijps.github.io/<project>/` it has no effect.
