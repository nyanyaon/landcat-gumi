import { PLUGIN_API_VERSION, type PluginManifest } from "@gumi/plugin-sdk";

/**
 * The static plugin manifest (handoff spec §6). `gumi-plugin build` reads this
 * TypeScript source of truth, validates it, and emits `manifest.json` — the file
 * the host parses BEFORE any plugin code runs.
 *
 * `apiVersion` is bound to the SDK's `PLUGIN_API_VERSION` so this plugin always
 * declares exactly the plugin API major it was compiled against (spec §5).
 */
export const manifest = {
  id: "lobar-gumi",
  name: "Lobar Gumi",
  version: "0.1.0",
  apiVersion: PLUGIN_API_VERSION,
  author: "nyanyaon",
  entries: { logic: "dist/logic.js", ui: "dist/ui/index.html" },
  activationEvents: ["onStartup"],
  // Declared capability ceilings. `network: []` = no egress requested (spec §4).
  permissions: { network: [] },
  contributes: {
    commands: [{ id: "hello", title: "Lobar Gumi: Hello" }],
    panels: [{ id: "main", title: "Lobar Gumi", location: "right", ui: "dist/ui/index.html" }],
  },
} satisfies PluginManifest;
