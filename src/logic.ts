import type { PluginContext, PluginModule } from "@gumi/plugin-sdk";
import { manifest } from "./manifest";
import { TEMPLATE_META } from "./templates/ids";
import { runTemplate } from "./framework/run";
import { installNetworkAdapters } from "./adapters";
// Side-effect import: registers every template descriptor into the registry.
import "./templates";

/**
 * The plugin's executable entry. `gumi-plugin build` bundles this file (and every
 * import) into ONE self-contained `dist/logic.js` for the QuickJS sandbox — the
 * host never resolves plugin imports (spec §3/§6).
 *
 * `ctx.host` is NOT the live host: it is the capability-gated membrane RPC proxy
 * (`@gumi/plugin-sdk`'s `PluginHostApi`). Every call is mediated; denied verbs are
 * structurally absent from the type.
 *
 * One handler shape serves every template (#298): the command id IS the template
 * id, so `runTemplate` dispatches through the registry. Ids come from the same
 * `TEMPLATE_META` the manifest declares, so the host's declared-vs-registered
 * consistency check can never drift.
 */
const plugin: PluginModule = {
  manifest,
  async activate(ctx: PluginContext) {
    // Attach the network-backed ingests to the shared runner (#299). `net` is
    // Gated, so the adapters themselves feature-detect before using it.
    installNetworkAdapters(ctx.host);

    ctx.log.info(`${manifest.name} activated`);

    for (const template of TEMPLATE_META) {
      ctx.commands.register(template.id, async (args) => {
        try {
          return await runTemplate(ctx.host, template.id, args);
        } catch (err) {
          // Surface the failure to the operator rather than dying silently; the
          // host still records the rejection.
          const message = err instanceof Error ? err.message : String(err);
          ctx.host.ui.toast({ message, level: "error" });
          throw err;
        }
      });
    }

    // `ctx.signal` aborts on teardown — hang cleanup off it.
    ctx.signal.addEventListener("abort", () => {
      ctx.log.debug(`${manifest.name} aborting`);
    });
  },
  async deactivate() {
    // Optional cleanup on graceful disable/uninstall (`ctx.signal` has already fired).
  },
};

export default plugin;
