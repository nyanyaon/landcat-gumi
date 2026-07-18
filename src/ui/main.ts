/**
 * The plugin's UI, rendered inside a null-origin sandboxed iframe (spec §3):
 * `sandbox="allow-scripts"`, CSP `connect-src 'none'` — no network, no ambient
 * host access. Talk to the plugin's logic plane via host-relayed messages.
 */
const root = document.getElementById("root");
if (root) {
  root.textContent = "Hello from the Lobar Gumi panel.";
}
