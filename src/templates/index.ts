/**
 * Template registration barrel — the one file a new layout touches besides its
 * own descriptor and `ids.ts`.
 *
 * Each template module calls `register(...)` at import time; importing this
 * barrel from `src/logic.ts` pulls them all into the bundle.
 */
import "./peta-kerja"; // #300
// import "./peta-telaah-spasial";   // #301

export {};
