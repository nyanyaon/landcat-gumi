/* ============================================================================
 * PROTOTYPE — react to this, NOT wired / NOT built (wayfinder #293).
 *
 * Sketches landcat's layout model + the template extension seam, grounded in the
 * REAL gumi facts pinned in docs/PLUGIN-SDK-CHEATSHEET.md:
 *   - a "layout" is a native gumi LayoutDocV2 (project.addLayout/updateLayout)
 *     → reuses map-frame + scale-bar + north-arrow + legend + text + line, and
 *     the USER can PDF-export it via gumi (the plugin cannot drive the exporter).
 *   - the layout renderer supports these element kinds ONLY:
 *       map-frame, text, title-block, shape(rect|ellipse|line), scale-bar,
 *       north-arrow, legend, image.  There is NO "table" kind.
 *   - spatial intersection = host.workers.gp.run("intersect", …) (turf, Baseline);
 *     intersect DROPS properties → we rejoin + measure() for areas.
 *   - the plugin's UI iframe (panel) is the CONTROL + PREVIEW surface, not the
 *     printable deliverable.
 *
 * The two forks to react to are called out inline as  // FORK.
 * ========================================================================== */

import type {
  FeatureCollection,
  LayoutNode,
  LayoutSheet,
  PluginHostApi,
} from "@gumi/plugin-sdk";

/* --------------------------------------------------------------------------
 * 1. THE EXTENSION SEAM — a template is a descriptor. Add one = add a file.
 * ------------------------------------------------------------------------ */

export interface LandcatTemplate {
  /** Raw id, namespaced by the host to `landcat-gumi.<id>`. */
  id: string; // "peta-kerja"
  title: string; // "Peta Kerja"

  /** Which ingest adapters this template consumes (see #292's adapter seam). */
  inputs: {
    subject: "selection"; // the feature(s) the user picked
    overlay: "postgis" | "mvt"; // the layer intersected against the subject
  };

  /** Compute the analysis (intersect subject × overlay, rejoin props, measure). */
  analyze(io: TemplateIo): Promise<Analysis>;

  /** Turn the analysis into ONE native gumi print sheet (scene graph). */
  buildSheet(analysis: Analysis, io: TemplateIo): LayoutSheet;
}

/** Adding "peta telaah spasial" (or a 3rd template) = one more entry here. */
export const TEMPLATES: Record<string, LandcatTemplate> = {
  "peta-kerja": petaKerja,
  // "peta-telaah-spasial": petaTelaahSpasial,  // same shape, different analyze/buildSheet
};

/* --------------------------------------------------------------------------
 * 2. ONE run command drives EVERY template (bound in activate()).
 * ------------------------------------------------------------------------ */

export async function runTemplate(host: PluginHostApi, templateId: string): Promise<void> {
  const t = TEMPLATES[templateId];
  if (!t) throw new Error(`unknown template ${templateId}`);

  const io = makeIo(host); // resolves selection extent → aoi + wires the ingest adapters
  const analysis = await t.analyze(io);

  // FORK A — WHERE THE LAYOUT LIVES.
  //   (recommended) native LayoutDocV2  → reuses gumi decorations + USER PDF export.
  const doc = await host.project.addLayout(t.title);
  await host.project.updateLayout(doc.id, { sheets: [t.buildSheet(analysis, io)] });

  host.ui.toast({ message: `${t.title} generated — open Layout to export`, level: "success" });
  // Export itself is a USER action in gumi's layout view (plugin cannot drive it).
}

/* --------------------------------------------------------------------------
 * 3. A CONCRETE TEMPLATE — PETA KERJA (work map).
 *    Subject = selected work-area feature(s); overlay = PostGIS parcels/zones.
 *    Output = an A4 landscape sheet: map frame + decorations + an analysis table
 *    of intersected area per class.
 * ------------------------------------------------------------------------ */

const petaKerja: LandcatTemplate = {
  id: "peta-kerja",
  title: "Peta Kerja",
  inputs: { subject: "selection", overlay: "postgis" },

  async analyze(io) {
    const subject = await io.loadSubject(); // selection → FeatureCollection
    const overlay = await io.loadOverlay(); // PostGIS HTTP → GeoJSON (AOI-bounded)

    // Spatial intersection (built-in gp worker). Keys are plugin-chosen (cheat-sheet).
    const cut = await io.host.workers.gp.run("intersect", {
      layers: { subject, overlay },
      params: { a: "subject", b: "overlay" },
    });
    // intersect() returns geometry only → rejoin the overlay's class attribute.
    const pieces = rejoinProps(cut.outputs[0]!.data, subject, overlay);

    // measure() appends area_m2 to each piece.
    const measured = await io.host.workers.gp.run("measure", {
      layers: { pieces },
      params: { layer: "pieces" },
    });

    const rows = rowsByClass(measured.outputs[0]!.data); // group by class, sum area
    return { pieces: measured.outputs[0]!.data, rows, totalAreaM2: sum(rows.map((r) => r.areaM2)) };
  },

  buildSheet(analysis, io) {
    // A4 landscape (297×210 mm). Native kinds only → the sheet is host-exportable.
    return sheetA4("peta-kerja", [
      node("mf", "map-frame", { x: 10, y: 20, w: 180, h: 165 }, {
        sourceFileId: io.host.project.id(),
        center: centerOf(io.aoi),
        scale: 5000,
        rotation: 0,
        grid: { enabled: true, mode: "metric" },
      }),
      node("sb", "scale-bar", { x: 10, y: 188, w: 60, h: 8 }, { frameId: "mf" }),
      node("na", "north-arrow", { x: 174, y: 24, w: 12, h: 16 }, { frameId: "mf" }),
      node("tt", "title-block", { x: 200, y: 8, w: 87, h: 12 }, {
        text: "PETA KERJA\n{{project}}",
      }),
      node("lg", "legend", { x: 200, y: 24, w: 87, h: 50 }, { entries: legendFor(analysis) }),

      // FORK B — HOW THE ANALYSIS IS WRITTEN.
      //   (recommended) a table built from text + line nodes (no native table kind),
      //   so it prints and exports with the sheet.
      ...analysisTable(analysis.rows, { x: 200, y: 80, w: 87, rowH: 6, title: "Analisis Luas" }),
    ]);
  },
};

/* --------------------------------------------------------------------------
 * 4. THE "TABLE" HELPER — the crux of FORK B. gumi has no table kind, so a
 *    table is a group of `text` cells + `line` rules the descriptor emits.
 * ------------------------------------------------------------------------ */

function analysisTable(
  rows: AnalysisRow[],
  box: { x: number; y: number; w: number; rowH: number; title: string },
): LayoutNode[] {
  const out: LayoutNode[] = [];
  let y = box.y;
  out.push(text(`${box.title}`, { x: box.x, y, w: box.w, h: 5 }, { size: 3, bold: true }));
  y += box.rowH;
  // header + a rule
  out.push(text("Kelas", { x: box.x, y, w: box.w * 0.6, h: box.rowH }, { size: 2.4 }));
  out.push(text("Luas (ha)", { x: box.x + box.w * 0.6, y, w: box.w * 0.4, h: box.rowH }, { size: 2.4, align: "right" }));
  y += box.rowH;
  out.push(hline({ x: box.x, y, w: box.w }));
  for (const r of rows) {
    out.push(text(r.label, { x: box.x, y, w: box.w * 0.6, h: box.rowH }, { size: 2.4 }));
    out.push(text((r.areaM2 / 1e4).toFixed(2), { x: box.x + box.w * 0.6, y, w: box.w * 0.4, h: box.rowH }, { size: 2.4, align: "right" }));
    y += box.rowH;
  }
  return out;
}

/* --------------------------------------------------------------------------
 * 5. TYPES + THIN HELPERS (stubs — exact prop schemas resolved at build from
 *    packages/modules/layout/src/decorations.ts).
 * ------------------------------------------------------------------------ */

export interface TemplateIo {
  host: PluginHostApi;
  aoi: BBox; // seeded from the selection's extent (see #292)
  loadSubject(): Promise<FeatureCollection>;
  loadOverlay(): Promise<FeatureCollection>;
}
export interface Analysis {
  pieces: FeatureCollection;
  rows: AnalysisRow[];
  totalAreaM2: number;
}
export interface AnalysisRow {
  label: string;
  areaM2: number;
}
type BBox = [number, number, number, number];

// A node in the LayoutDocV2 scene graph (transform + kind + props).
function node(
  id: string,
  kind: string,
  rect: { x: number; y: number; w: number; h: number },
  props: Record<string, unknown>,
): LayoutNode {
  return {
    id,
    kind,
    transform: { x: rect.x, y: rect.y, rotation: 0, scale: 1 },
    size: { w: rect.w, h: rect.h },
    props,
  };
}
function text(t: string, rect: { x: number; y: number; w: number; h: number }, opts: Record<string, unknown>) {
  return node(`t-${t.slice(0, 6)}-${rect.y}`, "text", rect, { text: t, ...opts });
}
function hline(rect: { x: number; y: number; w: number }) {
  return node(`ln-${rect.y}`, "shape", { ...rect, h: 0.2 }, { shapeType: "line", stroke: "#000000", strokeWidth: 0.5 });
}
function sheetA4(id: string, children: LayoutNode[]): LayoutSheet {
  return {
    id,
    size: { w: 297, h: 210 }, // A4 landscape, mm
    background: "#ffffff",
    position: { x: 0, y: 0 },
    root: { id: `${id}-root`, transform: { x: 0, y: 0, rotation: 0, scale: 1 }, children },
  };
}

// --- analysis stubs (real impls at build) ---
declare function makeIo(host: PluginHostApi): TemplateIo;
declare function rejoinProps(pieces: FeatureCollection, a: FeatureCollection, b: FeatureCollection): FeatureCollection;
declare function rowsByClass(fc: FeatureCollection): AnalysisRow[];
declare function legendFor(a: Analysis): { name: string; color: string; kind: "polygon" }[];
declare function centerOf(aoi: BBox): [number, number];
declare function sum(ns: number[]): number;
