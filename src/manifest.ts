import { PLUGIN_API_VERSION, type PluginManifest, type PluginParamDecl } from "@gumi/plugin-sdk";
import { TEMPLATE_META } from "./templates/ids";
import { PAPER_IDS } from "./framework/paper";
import { NETWORK_HOSTS } from "./config";
import { TEMPLATE_PARAMS } from "./templates/params";

/**
 * The static plugin manifest (handoff spec §6). `gumi-plugin build` bundles this
 * TypeScript source of truth, recovers the object, validates it, and emits
 * `manifest.json` — parsed by the host BEFORE any plugin code runs.
 *
 * Surface decisions (#293):
 *  - **No UI iframe.** Layouts are native `LayoutDocV2` documents, so there is no
 *    `entries.ui` and no `panels` contribution — the smallest sandbox surface
 *    that does the job.
 *  - Control is a **command per template**, plus a **`geoprocessors` entry per
 *    template** whose declarative params the HOST renders as a dialog, so
 *    per-job input needs no iframe.
 *  - `activationEvents: ["onCommand"]` — the QuickJS context spins only when a
 *    template is actually run.
 */

/** Params every template accepts; templates append their own in #300/#301. */
const COMMON_PARAMS: PluginParamDecl[] = [
  {
    id: "paper",
    label: "Ukuran Kertas",
    type: "select",
    options: PAPER_IDS.map((id) => ({ value: id, label: id })),
    default: "A4",
  },
  {
    id: "orientation",
    label: "Orientasi",
    type: "select",
    options: [
      { value: "landscape", label: "Landscape" },
      { value: "portrait", label: "Portrait" },
    ],
    default: "landscape",
  },
  { id: "scale", label: "Skala 1 :", type: "number", default: 1000, min: 100, step: 100 },
  { id: "basemap", label: "Tampilkan Citra (basemap)", type: "boolean", default: true },
];

export const manifest = {
  id: "landcat-gumi",
  name: "Landcat Gumi",
  version: "0.1.0",
  apiVersion: PLUGIN_API_VERSION,
  author: "nyanyaon",
  entries: { logic: "dist/logic.js" },
  activationEvents: ["onCommand"],
  // Egress ceiling (#299). Declaration is the CEILING, the runtime prompt is the
  // grant — the host refuses any host not listed here, and refuses private /
  // internal / same-app addresses regardless. Sourced from `src/config.ts` so
  // the allowlist can never drift from the URLs the adapters actually call.
  permissions: { network: NETWORK_HOSTS },
  contributes: {
    commands: TEMPLATE_META.map((t) => ({
      id: t.id,
      title: `Landcat: ${t.title}`,
      category: "Landcat",
    })),
    // NB: contribution ids must be unique ACROSS kinds (host validator), so the
    // param-dialog entry cannot reuse the command's id.
    geoprocessors: TEMPLATE_META.map((t) => ({
      id: `${t.id}-params`,
      title: t.title,
      category: "Landcat",
      description: t.description,
      // Common paper/scale/basemap params, then whatever the template adds.
      params: [...COMMON_PARAMS, ...(TEMPLATE_PARAMS[t.id] ?? [])],
    })),
  },
} satisfies PluginManifest;
