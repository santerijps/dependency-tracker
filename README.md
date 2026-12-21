# Dependency Tracker

A visual graph of nested parts and their dependencies. Model any system as nodes linked by
`has` (parent → child) and `requires` (dependent → dependency), and see what is blocked and
why, down to the exact link.

- Spec: [docs/spec.md](docs/spec.md)
- Designs: [docs/design/index.html](docs/design/index.html)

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

## Develop

Needs [Bun](https://bun.com) 1.5 or later.

```bash
bun install
```

```bash
bun run dev
```

| Command         | What it does                  |
| --------------- | ----------------------------- |
| `bun fmt`       | Format everything             |
| `bun lint`      | Lint                          |
| `bun check`     | Type-check                    |
| `bun test`      | Run the tests in `test/`      |
| `bun run build` | Production build into `dist/` |

## Deploy

`.github/workflows/pages.yml` checks and builds every push and pull request, and deploys `main`
to GitHub Pages. Set _Settings → Pages → Source_ to _GitHub Actions_ once.
