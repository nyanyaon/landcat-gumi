/**
 * The template roster — ONE source of truth, imported by both `src/manifest.ts`
 * (static contributions) and `src/logic.ts` (runtime handler binding), so the
 * declared-vs-registered consistency check the host runs after `activate` can
 * never drift.
 *
 * Adding a template: add an entry here, then `register(...)` its descriptor in
 * `src/templates/index.ts`.
 */
export interface TemplateMeta {
  id: string;
  title: string;
  description: string;
}

export const TEMPLATE_META: TemplateMeta[] = [
  {
    id: "peta-kerja",
    title: "Peta Kerja",
    description: "Peta kerja lapangan: bidang dimohonkan terhadap bidang terdaftar di sekitarnya.",
  },
  {
    id: "peta-telaah-spasial",
    title: "Peta Telaah Spasial",
    description: "Telaah bidang dimohonkan terhadap kawasan hutan, KKP, RTRW, LSD/LP2B, dan aset.",
  },
];
