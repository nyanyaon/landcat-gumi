/**
 * Paper sizes in millimetres — layout paper space is mm (gumi layout CONTEXT).
 *
 * Paper size is a USER parameter (#296): the telaah sample is A3 because the
 * parcel exceeds 25 Ha, but the operator chooses. `suggestPaper` encodes that
 * rule of thumb as a default only — it never overrides an explicit choice.
 */

export interface PaperSpec {
  id: string;
  /** Width in mm, after orientation is applied. */
  w: number;
  /** Height in mm, after orientation is applied. */
  h: number;
  orientation: "landscape" | "portrait";
}

/** Portrait dimensions (w × h); landscape swaps them. */
const PORTRAIT: Record<string, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  A3: { w: 297, h: 420 },
  A2: { w: 420, h: 594 },
  A1: { w: 594, h: 841 },
  A0: { w: 841, h: 1189 },
};

export const PAPER_IDS = Object.keys(PORTRAIT);

/** Resolve a paper id + orientation into concrete mm. Unknown ids fall back to A4. */
export function paper(id: string, orientation: "landscape" | "portrait" = "landscape"): PaperSpec {
  const base = PORTRAIT[id] ?? PORTRAIT.A4!;
  const resolvedId = PORTRAIT[id] ? id : "A4";
  return orientation === "landscape"
    ? { id: resolvedId, w: base.h, h: base.w, orientation }
    : { id: resolvedId, w: base.w, h: base.h, orientation };
}

/**
 * Default paper for a subject area, in square metres. The 25 Ha threshold comes
 * from the telaah sample (#296): bigger parcels need a bigger sheet to stay
 * legible at a sane print scale.
 */
export function suggestPaper(areaM2: number): string {
  const ha = areaM2 / 10_000;
  if (ha > 400) return "A1";
  if (ha > 100) return "A2";
  if (ha > 25) return "A3";
  return "A4";
}
