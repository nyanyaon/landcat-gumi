# `@gumi/plugin-sdk` cheat-sheet (for landcat-gumi)

Exact signatures landcat-gumi will call, pinned from source so no build ticket re-derives them.
Wayfinder ticket: [#291](https://github.com/nyanyaon/gumi/issues/291). API major: **`PLUGIN_API_VERSION = 1`**.

**Sources** (in the gumi monorepo):
- `packages/plugin-sdk/src/index.ts` — the frozen surface (all types below are verbatim).
- `packages/host/src/workers/gpWorker.ts` — the `gp.run` op catalog + per-op params.
- `packages/host/src/plugins/ui/plugin-ui-assembly.ts` — the `window.gumi` UI↔logic bridge.
- `docs/plugin-system/handoff-spec.md` §3/§4/§6/§7 — sandbox, capabilities, package, net proxy.

---

## 0. Capability tiers (what a call costs)

- **Baseline** — ungated, free, no prompt. All `project` reads+writes (undoable), `selection`, `map` reads, `bus.on`, `workers.gp.run`, per-plugin `storage.readFile/writeFile`, `ui.toast/showPanel/hidePanel`, `registry.runCommand` (own), `history` reads + `commit`.
- **Gated** — runtime consent prompt on first use (host chrome; grant persists). `net`, cross-project storage reads, `ui.open*` file flows, `history.undo/redo/reset`.
- **Denied** — structurally absent from the types. `bus.emit`, `ui.confirm/prompt`, destructive storage, canvas/viewport/layout-surface **mounts**, raw `workers.gis/export`, driving the PDF exporter, running other plugins' commands.

Key lever: no ambient egress → broad read+compute+undoable-write are free (a plugin can't leak what it reads).

---

## 1. Manifest (`src/manifest.ts` → `manifest.json`, validated before any code runs)

```ts
interface PluginManifest {
  id: string; name: string; version: string;
  apiVersion: number;                 // = PLUGIN_API_VERSION (1); integer major only
  author: string;                     // unverified, informational
  icon?: string;
  entries: { logic: string; ui?: string };
  activationEvents: ("onStartup" | "onCommand" | "onFileType")[];
  permissions: { network?: string[]; files?: string[] };  // ceiling, not grant
  contributes?: PluginContributes;
}
```
- `permissions.network` = the **allowlist ceiling** for `net`. Empty/absent ⇒ `host.net` is absent entirely. Host suffix wildcards allowed (`"*.example.com"`). `*.gumi`/same-app/internal always refused regardless.
- Compat: additive-only within a major; feature-detect newer members (`if (host.net)`); host accepts `{current, current−1}` majors, else hard-refused pre-spin.

## 2. Lifecycle (`src/logic.ts` → `dist/logic.js`, IIFE → `globalThis.__gumiPlugin`)

```ts
interface PluginModule {
  manifest: PluginManifest;
  activate(ctx: PluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}
interface PluginContext {
  host: PluginHostApi;          // the gated RPC proxy (NOT the live HostApi)
  log: PluginLogger;            // debug/info/warn/error
  signal: AbortSignal;          // aborts on deactivate/quarantine — hang cleanup here
  commands: { register(id: string, handler: (args: unknown) => unknown | Promise<unknown>): void };
}
```
- `commands.register(id, …)` uses the **raw** (un-namespaced) id from `contributes.commands`. Host namespaces to `${manifest.id}.${id}`.
- **Consistency check after `activate`:** a handler for an id NOT in `contributes.commands` → activation FAILS (quarantine). A declared command with no handler → warning only.

## 3. Contribution kinds (all 6 are declarative data; handlers re-bound by id)

```ts
interface PluginContributes {
  commands?:       { id; title; category?; shortcut?; icon? }[];
  tools?:          { id; title; group: "select"|"draw"|"measure"|"edit"|"layout"|"custom"; icon; cursor?; command; flyout? }[];
  panels?:         { id; title; location: "left"|"right"|"bottom"|"toolbar"; icon?; order?; ui? }[];
  fileHandlers?:   { id; label; extensions: string[]; import?: boolean; export?: boolean }[];
  geoprocessors?:  { id; title; category; description?; params: PluginParamDecl[] }[];
  layoutElements?: { id; title; icon; defaultSize: { w: number; h: number } /* mm */ }[];
}
```
- **Untrusted panels + layoutElements render as the plugin's own `dist/ui` inside a null-origin iframe** — never a host React component. `ui?` on a panel points inside `dist/ui`.
- `PluginParamDecl` types: `number`(default/min/max/step/unit), `string`, `boolean`, `select`(options), `layer`, `layers` — rendered by the host dialog.

---

## 4. `ctx.host` — the API landcat leans on

### `host.project` (Baseline — full read + write, undoable)
```ts
id(): string|null;  name(): string|null;  crs(): string;
listLayers(): LayerSummary[];  getLayer(id): LayerDoc|null;
currentLayerId(): string|null;  setCurrentLayer(id|null): void;
addLayer(l: NewLayer): Promise<LayerDoc>;
updateLayer(id, patch: Partial<LayerDoc>): Promise<void>;  removeLayer(id): Promise<void>;
addFeatures(layerId, features: Feature[]): Promise<void>;
updateFeature(featureId, geometry): Promise<void>;
updateFeatureProps(featureId, props): Promise<void>;
removeFeatures(featureIds: string[]): Promise<void>;
gesture<T>(label, fn): Promise<T>;                          // one undo step; nested writes coalesce
commitFeatures(features, opts?: { layerId?; resolve?: "scratch"|"typed" }): Promise<CommitResult>;
addSurface(sourceLayerId, name?): Promise<string>;          // TIN from Z points
listMaps(): MapDocSummary[];  getMap(id): MapDoc|null;  activeMapId(): string|null;
listLayouts(): LayoutDocSummary[];  getLayout(id): StoredLayoutDoc|null;
addLayout(name: string): Promise<LayoutDocV2>;
updateLayout(id, patch: Partial<Omit<LayoutDoc,"id">> | Partial<Omit<LayoutDocV2,"id">>): Promise<void>;
```
- `CommitResult = { layerId; featureIds: string[]; createdLayer: boolean; promotedToMixed: boolean }`.
- Feature type = GeoJSON `Feature<Geometry, GeoJsonProperties>` (re-exported from the SDK).
- **Layout write model** (see §layout below): `addLayout` → `LayoutDocV2` scene graph; mutate via `updateLayout`.

### `host.selection` (Baseline) — the brief's "select feature" step
```ts
current(): { layerIds: string[]; featureIds: string[] };
set(sel: { layerIds?: string[]; featureIds?: string[] }): void;
clear(): void;
```
Note: `current()` returns **ids only** — resolve geometry via `project.getLayer(id).features` / feature lookups.

### `host.map` (Baseline — READS ONLY; no canvas mount)
```ts
zoomToLayers(layerIds: string[]): void;
metersPerPixel(): number;
pickFeature(lngLat: [lng,lat] | [lng,lat,alt], tolPx?): { layerId; featureId } | null;
```

### `host.workers.gp` (Baseline) — **spatial intersection lives here**
```ts
gp.run(opId: string, input: GpInput): Promise<GpResult>;
type GpInput  = { layers: Record<string, FeatureCollection>; params: Record<string, unknown> };
type GpResult = { outputs: { name: string; data: FeatureCollection }[]; meta?: Record<string, unknown> };
```
`input.layers` is keyed by **plugin-chosen names**; `params` reference those keys. Ops pass **inline FeatureCollections** — NOT doc layer ids.

| opId | params | output name | notes |
|---|---|---|---|
| `buffer` | `{ layer, distance, units?="meters" }` | `Buffer` | |
| `intersect` | `{ a, b }` | `Intersect` | **Polygon/MultiPolygon only; pairwise; DROPS properties** (geometry only) |
| `union` | `{ a, b }` | `Union` | polygons only, pairwise |
| `difference` | `{ a, b }` | `Difference` | polygons only, pairwise |
| `clip` | `{ layer, mask }` | `Clipped` | = intersect(layer, mask) |
| `simplify` | `{ layer, tolerance?=0.001, highQuality?=false }` | `Simplified` | |
| `smooth` | `{ layer, sharpness?=0.85, resolution?=10000 }` | `Smoothed` | LineString only |
| `densify` | `{ layer, segmentLength?=1, units?="kilometers" }` | `Densified` | LineString only |
| `measure` | `{ layer }` | `Measured` | appends `area_m2`, `length_m`, `centroid_lng/lat` to props |

⚠️ **`intersect` returns geometry only** — to write analysis (which parcel ∩ which zone, with attributes) landcat must **rejoin source properties itself** after the op (e.g. tag inputs before, or intersect pairwise and carry keys), then `measure` for areas.

Example:
```ts
const r = await host.workers.gp.run("intersect", {
  layers: { parcels: parcelsFC, zones: zonesFC },
  params: { a: "parcels", b: "zones" },
});
const pieces = r.outputs[0].data;   // FeatureCollection of ∩ polygons (no props)
```

### `host.storage` (Baseline namespaced / Gated cross-project)
```ts
readFile(path): Promise<Uint8Array|null>;   writeFile(path, data: Uint8Array|string): Promise<void>;   // own private ns — good for tile/query caching
listProjects(): Promise<ProjectIndexEntry[]>;               // Gated
openProject(id): Promise<void>;                             // Gated
readDrawingData(fileId): Promise<{layers; features}|null>;  // Gated
```

### `host.ui` (Baseline toast/panels / Gated file flows)
```ts
showPanel(id): void;  hidePanel(id): void;
toast(opts: { message; level?: "info"|"success"|"warn"|"error"; duration?; sticky?; action? }): ToastHandle;
openImport(opts?): void;  openExport(opts?): void;  openFilePicker(): void;   // Gated
```
No modal `confirm`/`prompt` — a plugin's own confirmations render in its iframe.

### `host.registry` / `host.history` / `host.bus`
```ts
registry.runCommand(id, args?): void|Promise<void>;         // OWN commands only
history: { canUndo(); canRedo(); commit(label?); subscribe(fn): ()=>void;  undo()/redo()/reset() /*Gated*/ };
bus.on<K>(event: K, handler): () => void;                   // events: project:*, layer:*, feature:*, selection:changed, tool:activated, viewport:changed, layer:order/style-changed
```

### `host.net?` (Gated; **feature-detect** `if (host.net)`) — MVT + PostGIS-over-HTTP
```ts
net.fetch(url: string, req?: {
  method?: "GET"|"POST"|"PUT"|"PATCH"|"DELETE"|"HEAD"; headers?: Record<string,string>; body?: string|Uint8Array;
}): Promise<{ status: number; headers: Record<string,string>; body: Uint8Array }>;   // inert bytes; decode yourself
```
**Hard limits** (handoff-spec §4/§7): host must be in `permissions.network` allowlist; **cookieless**; no `*.gumi`/same-app/private-or-internal IPs (SSRF guard, DNS-rebind re-checked server-side); req body **≤ 1 MiB**, response **≤ 8 MiB**, timeout **15 s**, rate **60/min/user**, redirects **not** auto-followed. → tile pyramids/large PostGIS pulls must be AOI-bounded.

---

## 5. UI ↔ logic bridge (inside the iframe, `dist/ui`)

The host injects `window.gumi` into the panel/layoutElement iframe (the ONLY channel; the frame has zero host capability):
```ts
window.gumi.invokeCommand(command: string, args): Promise<result>;  // runs one of THIS plugin's own logic commands (gate-mediated)
window.gumi.report(payload): void;                                   // plain-data notification up to host
window.gumi.parentOrigin: string | null;                            // host origin, self-checks only
```
Flow: iframe `invokeCommand` → host relays → plugin `logic.js` command handler → handler uses `ctx.host.*` (gated) → result back to the iframe promise.

---

## 6. Install / v1 acceptance path (confirmed)

Build+package with the CLI (`gumi-plugin scaffold/build/package`) → `plugin.zip` (§6: `manifest.json`, `dist/logic.js`, `dist/ui/…`). Install into a running gumi via:
- **`routes/dev.plugin-zip-install.tsx`** — exposes `window.__gumiZipInstall` (Playwright-drivable): unzip+guards → validate → SHA-256 pin → **host consent dialog** (`app/PluginConsentDialog.tsx`) → install+persist (IndexedDB + OPFS) → command runs through the real Worker+QuickJS.
- **`app/PluginManagerModal.tsx`** — the manager UI (list/enable/disable/uninstall).

**Proven headless** (tracer [#290](https://github.com/nyanyaon/gumi/issues/290)): the real zip → unzip guards → `validateManifest` → `extractPluginLogic` → real QuickJS `activate` → `runCommand` → `ui.toast`. **Not yet proven:** the in-browser consent click-through + iframe panel render — remains part of final v1 acceptance.

---

## 7. Consequences for landcat's build (quick map of brief → API)

| Brief step | API |
|---|---|
| select feature | `host.selection.current()` + `project.getLayer().features` |
| load from current selection | resolve selected ids to features (Baseline, no net) |
| load from MVT | `host.net.fetch(".pbf")` → decode→GeoJSON in `logic.js` → `project.addFeatures` (AOI-bounded; ≤8 MiB/tile, 60/min) |
| load from PostGIS | `host.net.fetch` to a **public HTTP** front (PostgREST/pg_featureserv) — no raw DB |
| spatial intersection | `host.workers.gp.run("intersect", { layers:{a,b}, params:{a,b} })` — rejoin props + `measure` for areas |
| write analysis onto layout | `project.addLayout` → `LayoutDocV2` scene graph + `updateLayout`; and/or a `layoutElement`/`panel` iframe rendering the analysis table |
| export | **not from the plugin** — user triggers gumi's own layout PDF export |
| extension seam (add a template) | a template descriptor bound to a `command` + a `layoutElement`/`panel`; declared in `contributes`, handler in `logic.js` |

---

## Appendix — layout types (for the layout-model decision, [#293](https://github.com/nyanyaon/gumi/issues/293))
```ts
interface LayoutDocV2 { id; name; schemaVersion: 2; crs: string; sheets: LayoutSheet[] }
interface LayoutSheet { id; size:{w;h}; bleedMm?; marks?; background: string; position:{x;y}; root: LayoutNode }
interface LayoutNode { id; transform:{x;y;rotation;scale}; size?:{w;h}; clip?; kind?; props?; children?: LayoutNode[] }
// v1 flat form (also readable): LayoutDoc { id; name; pageCount; pages: LayoutPage[] }
//   LayoutPage { id; size; bleedMm?; marks?; background; elements: LayoutElement[] }
//   LayoutElement { id; kind; x; y; w; h; rotation?; props }
```
`addLayout` returns `LayoutDocV2`; `getLayout` returns `StoredLayoutDoc = LayoutDoc | LayoutDocV2`.

---

## 8. Gotchas found the hard way

- **Contribution ids must be unique ACROSS kinds, not just within one.** The host validator
  rejects a manifest where a `commands` entry and a `geoprocessors` entry share an id
  (`duplicate contribution id "x" (contribution ids must be unique within and across
  contribution kinds)`). landcat suffixes its param dialogs `-params` for this reason.
- **`validateManifest` returns contribution ids already namespaced** as `${pluginId}.${id}`,
  but `buildActivateSnippet` / `ctx.commands.register` want the **raw** un-namespaced id.
  Strip the prefix when feeding validator output back into the activation path.
- **`selection.current()` may return empty `layerIds`** while still naming `featureIds` — fall
  back to scanning `project.listLayers()` rather than assuming the layer set is populated.
- **The QuickJS sandbox has NO `TextDecoder` / `TextEncoder` / `atob`.** Verified by probe —
  available globals are `Uint8Array`, `DataView`, `ArrayBuffer`, `JSON`, `Math`, `Map`,
  `Promise`, `BigInt`, `String.fromCharCode`. Since `net.fetch` returns `body: Uint8Array`,
  **even parsing a JSON response requires hand-rolled UTF-8 decoding** (`src/adapters/utf8.ts`).
  This also rules out libraries that decode strings via `TextDecoder` — notably `pbf`, and
  therefore `@mapbox/vector-tile`, which is why landcat ships its own MVT decoder.
- **`permissions.network` is a build-time constant.** The allowlist is baked into the package
  and validated before any code runs, so endpoint hosts cannot be configured at runtime —
  changing one means editing `src/config.ts`, rebuilding, and re-installing (a new package is
  a new consent).
- **EVERY `ctx.host.*` call is async — even where the SDK types a plain return.** `selection.current(): {...}`,
  `project.listLayers(): LayerSummary[]`, `project.id(): string|null`, `map.metersPerPixel(): number` are all
  RPC over the membrane and resolve to **Promises**; the frozen types understate this. Forgetting an `await`
  yields a Promise where an object is expected (`listLayers().map is not a function`). Corollary: any
  **synchronous** function of yours can make no host calls at all — resolve what it needs beforehand.
- **`project.gesture(label, fn)` cannot be used from a plugin.** Functions never cross the membrane, so the
  host receives `undefined` for `fn` and the callback never runs — verified: the host saw
  `["string","undefined"]`. Issue writes sequentially and coalesce with `history.commit(label)` instead.
- **`net.fetch` body is NOT a `Uint8Array` in the guest.** It is declared as one, but marshalling is data-only:
  it arrives as a plain **array-like object** (numeric keys, `instanceof Uint8Array === false`, `.length`
  absent). Normalise it before decoding or you silently read zero bytes.
- **No `Intl`.** `Number.prototype.toLocaleString("id-ID")` returns an ungrouped `"1000"`. Format numbers
  yourself (landcat has `groupThousands`).
