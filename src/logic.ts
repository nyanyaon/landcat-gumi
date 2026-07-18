import type { PluginContext, PluginModule } from "@gumi/plugin-sdk";
import { manifest } from "./manifest";

/**
 * The plugin's executable entry. `gumi-plugin build` bundles this file (and every
 * import) into ONE self-contained `dist/logic.js` for the QuickJS sandbox — the
 * host never resolves plugin imports (spec §3/§6).
 *
 * `ctx.host` is NOT the live host: it is the capability-gated membrane RPC proxy
 * (`@gumi/plugin-sdk`'s `PluginHostApi`). Every call is mediated; denied verbs are
 * structurally absent from the type.
 */
const plugin: PluginModule = {
  manifest,
  async activate(ctx: PluginContext) {
    // This plugin also ships a UI panel; the host renders `dist/ui/index.html`
    // in a null-origin sandboxed iframe and relays messages (spec §3).
    ctx.log.info(`${manifest.name} activated`);

    // Bind the "hello" command declared in `manifest.contributes.commands` (raw,
    // un-namespaced id). The host namespaces it to `${manifest.id}.hello` and invokes
    // this handler by id when the command runs; its return value flows back to the host.
    ctx.commands.register("hello", async (args) => {
      ctx.host.ui.toast({ message: `Hello from ${manifest.name}!`, level: "info" });
      return { ok: true, args };
    });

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
