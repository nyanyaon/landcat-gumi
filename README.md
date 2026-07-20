# Landcat Gumi

An extensible **layout-analysis plugin for [gumi](https://github.com/nyanyaon/gumi)**, for BPN
land-registration work (*pendaftaran tanah*).

Select the requested parcel (*bidang dimohonkan*) in gumi, and landcat pulls the surrounding
data, runs the spatial checks, and composes a native print sheet you can export to PDF from
gumi itself.

Two templates ship in v1:

| Template | What it is |
| --- | --- |
| **Peta Kerja** | The surveyor's field map — the requested parcel against registered neighbours (*bidang terdaftar*), with location, legend and berkas metadata. No computed analysis. |
| **Peta Telaah Spasial** | The spatial review — the parcel checked against Kawasan Hutan, KKP (Persil/HGU), PIPPIB, RTRW, Garis Pantai, Sungai, Aset Pemda, LSD and LP2B, producing a generated **Hasil Analisis**. |

Planning and decisions live on the
[wayfinder map](https://github.com/nyanyaon/gumi/issues/289).

## Layout

```
src/
  manifest.ts          static manifest — commands + host-rendered param dialogs
  logic.ts             sandbox entry; binds one command per template
  templates/
    ids.ts             the template roster (manifest + runtime read the same list)
    index.ts           registration barrel
  framework/
    types.ts           the LandcatTemplate seam
    registry.ts        register() / getTemplate()
    run.ts             the shared runner: selection -> AOI -> analyze -> buildSheet -> layout
    paper.ts           paper sizes (mm) + the >25 Ha suggestion rule
    sheet.ts           node/text/box/legend/map-frame/table/list helpers
docs/
  PLUGIN-SDK-CHEATSHEET.md   exact @gumi/plugin-sdk signatures this plugin calls
  prototypes/                react-to sketches (not wired)
```

## Adding a template

1. Add an entry to `src/templates/ids.ts`.
2. Write the descriptor — `analyze(io)` computes, `buildSheet(analysis, io)` composes — and
   `register(...)` it.
3. Import it from `src/templates/index.ts`.

Nothing else changes: the runner, manifest plumbing and sheet helpers are shared.

## Develop

```sh
gumi-plugin build      # bundle dist/logic.js and emit manifest.json
gumi-plugin package    # zip to the installable plugin layout (spec §6)
```

Until `@gumi/plugin-sdk` and `@gumi/plugin-cli` are published
([#297](https://github.com/nyanyaon/gumi/issues/297)), build via the gumi monorepo's CLI:

```sh
node ../gumi/packages/plugin-cli/bin/gumi-plugin.mjs build   .
node ../gumi/packages/plugin-cli/bin/gumi-plugin.mjs package .
```

Produces the installable package:

```
manifest.json
dist/logic.js
```

Author against `@gumi/plugin-sdk` only — the frozen, capability-gated surface. There is no UI
iframe: layouts are native gumi `LayoutDocV2` documents, and per-job input is collected by the
host-rendered geoprocessor dialog.
