# Lobar Gumi

A gumi plugin, scaffolded with `gumi-plugin`.

## Develop

```sh
gumi-plugin build      # bundle dist/logic.js + dist/ui/ and emit manifest.json
gumi-plugin package    # zip to the installable plugin layout
```

The package layout produced by `package` (handoff spec §6):

```
manifest.json
dist/logic.js
dist/ui/index.html
```

Author against `@gumi/plugin-sdk` only. Edit `src/manifest.ts` (static metadata)
and `src/logic.ts` (the sandboxed executable entry).
