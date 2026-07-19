/**
 * Template registration barrel — the one file a new layout touches besides its
 * own descriptor and `ids.ts`.
 *
 * Each template module calls `register(...)` at import time; importing this
 * barrel from `src/logic.ts` pulls them all into the bundle.
 *
 * Pending:
 *   import "./peta-kerja";            // #300
 *   import "./peta-telaah-spasial";   // #301
 *
 * Until those land, the commands are declared and bound but `runTemplate`
 * reports "template … is not registered" — an honest, visible no-op rather than
 * a silent failure.
 */
export {};
