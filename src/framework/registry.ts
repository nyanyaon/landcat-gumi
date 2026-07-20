/**
 * The template registry (#298).
 *
 * This is the extension seam's whole surface: registering a descriptor makes a
 * new layout runnable. `peta-kerja` (#300) and `peta-telaah-spasial` (#301) each
 * land by adding one `register(...)` call — nothing else in the plugin changes.
 */
import type { LandcatTemplate } from "./types";

const TEMPLATES = new Map<string, LandcatTemplate<never>>();

/** Register a template descriptor. Ids must match `TEMPLATE_META` in `src/templates/ids.ts`. */
export function register<T>(template: LandcatTemplate<T>): void {
  TEMPLATES.set(template.id, template as unknown as LandcatTemplate<never>);
}

export function getTemplate(id: string): LandcatTemplate<never> | undefined {
  return TEMPLATES.get(id);
}

export function registeredIds(): string[] {
  return [...TEMPLATES.keys()];
}
