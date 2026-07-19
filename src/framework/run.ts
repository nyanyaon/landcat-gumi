/**
 * The shared runner (#298): one command handler drives every template.
 *
 *   resolve params → resolve subject (selection) → derive AOI →
 *   analyze() → buildSheet() → project.addLayout + updateLayout → toast
 *
 * Export stays a USER action: the plugin composes a native layout, and gumi's
 * own PDF export runs it (driving the exporter is Denied to plugins, #293).
 */
import type { Feature, FeatureCollection, Geometry, PluginHostApi } from "@gumi/plugin-sdk";
import { getTemplate, registeredIds } from "./registry";
import { paper, suggestPaper } from "./paper";
import type { BBox, IngestAdapters, TemplateIo, TemplateParams } from "./types";

/** Adapter set the framework ships with; #299 attaches `postgis` / `mvt`. */
let adapters: Partial<IngestAdapters> = {};

/** Called by the adapter module (#299) to extend the ingest surface. */
export function installAdapters(extra: Partial<IngestAdapters>): void {
  adapters = { ...adapters, ...extra };
}

/* -------------------------------------------------------------- selection */

/**
 * Resolve the user's selection to features. `selection.current()` returns ids
 * only, so geometry is read back through `project` (both Baseline).
 */
export async function loadSelection(host: PluginHostApi): Promise<FeatureCollection> {
  // NB: every host call is ASYNC across the membrane, even where the SDK types
  // a plain return (`current(): {...}`, `listLayers(): LayerSummary[]`). Missing
  // an await yields a Promise where an object is expected.
  const sel = await host.selection.current();
  const wanted = new Set(sel.featureIds ?? []);
  const layerIds = sel.layerIds?.length
    ? sel.layerIds
    : (await host.project.listLayers()).map((l) => l.id);

  const features: Feature<Geometry>[] = [];
  for (const layerId of layerIds) {
    const layer = await host.project.getLayer(layerId);
    if (!layer) continue;
    for (const f of layer.features.features) {
      if (wanted.size === 0 || wanted.has(String(f.id ?? ""))) features.push(f);
    }
  }
  return { type: "FeatureCollection", features };
}

/* -------------------------------------------------------------------- aoi */

/** Bounding box over a feature collection, in lng/lat. */
export function bboxOf(fc: FeatureCollection): BBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const visit = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === "number" && typeof c[1] === "number") {
      const [x, y] = c as [number, number];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      return;
    }
    for (const part of c) visit(part);
  };
  for (const f of fc.features) {
    const g = f.geometry as { coordinates?: unknown } | null;
    if (g && "coordinates" in g) visit(g.coordinates);
  }
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
}

/** Grow a bbox by a fraction of its own span, so the subject isn't flush to the frame. */
export function padBBox(b: BBox, frac = 0.15): BBox {
  const dx = (b[2] - b[0]) * frac || 0.0005;
  const dy = (b[3] - b[1]) * frac || 0.0005;
  return [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy];
}

export function centerOf(b: BBox): [number, number] {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

/** Rough planar area in m² — only used to suggest a default paper size. */
export function approxAreaM2(b: BBox): number {
  const mPerDegLat = 110_540;
  const mPerDegLng = 111_320 * Math.cos(((b[1] + b[3]) / 2) * (Math.PI / 180));
  return Math.abs((b[2] - b[0]) * mPerDegLng * (b[3] - b[1]) * mPerDegLat);
}

/* ----------------------------------------------------------------- params */

function normalizeParams(args: unknown, areaM2: number): TemplateParams {
  const a = (args ?? {}) as Record<string, unknown>;
  const paperId = typeof a.paper === "string" && a.paper ? a.paper : suggestPaper(areaM2);
  return {
    ...a,
    paper: paperId,
    orientation: a.orientation === "portrait" ? "portrait" : "landscape",
    scale: typeof a.scale === "number" && a.scale > 0 ? a.scale : 1000,
    basemap: a.basemap !== false,
  };
}

/* -------------------------------------------------------------------- run */

export interface RunResult {
  layoutId: string;
  sheetId: string;
}

/**
 * Run one template end-to-end. Throws with a clear message when the selection
 * is empty or the template id is not registered — both surface as a toast.
 */
export async function runTemplate(
  host: PluginHostApi,
  templateId: string,
  args?: unknown,
): Promise<RunResult> {
  const template = getTemplate(templateId);
  if (!template) {
    throw new Error(
      `template "${templateId}" is not registered (available: ${registeredIds().join(", ") || "none"})`,
    );
  }

  const subject = await loadSelection(host);
  if (subject.features.length === 0) {
    throw new Error("Pilih bidang terlebih dahulu — tidak ada fitur yang dipilih.");
  }
  const raw = bboxOf(subject);
  if (!raw) throw new Error("Fitur terpilih tidak memiliki geometri.");
  const aoi = padBBox(raw);

  const params = normalizeParams(args, approxAreaM2(raw));
  // Resolved here because `buildSheet` is synchronous and therefore cannot make
  // host calls at all.
  const projectId = await host.project.id();
  const io: TemplateIo = {
    host,
    projectId,
    params,
    paper: paper(params.paper, params.orientation),
    aoi,
    subject,
    load: { selection: () => loadSelection(host), ...adapters } as IngestAdapters,
  };

  const analysis = await template.analyze(io);
  const built = template.buildSheet(analysis, io);

  // One undo step for the whole document write.
  const doc = await host.project.addLayout(template.title);
  await host.project.updateLayout(doc.id, { sheets: [built] });

  await host.ui.toast({
    message: `${template.title} dibuat — buka Layout untuk ekspor PDF.`,
    level: "success",
  });
  return { layoutId: doc.id, sheetId: built.id };
}
