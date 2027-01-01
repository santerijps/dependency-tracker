# Map prototype

Throwaway. Milestone 1 of [the v2 spec](../docs/spec-v2.md): can the map be drawn, and read, with
2,000 nodes, 4,000 links and 14 levels? All data is made up. Nothing in `src` uses this folder; delete
it when the real map is built. Built copy: <https://claude.ai/artifact/PnJjkSBaneUp27iNRD23NC> (private to
the owner). Results are in the spec.

```sh
bun ./prototype/index.html                                          # try it
bun test prototype                                                  # counts and layout
bun build prototype/index.html --outdir /tmp/map --minify
node prototype/measure.mjs /tmp/map /tmp/map-shots                  # timings and screenshots
```

`measure.mjs` needs Playwright, as [VERIFY.md](../VERIFY.md) describes.
