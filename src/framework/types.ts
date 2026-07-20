/**
 * The landcat template seam (wayfinder #293, #298).
 *
 * A "template" is a descriptor: it knows what data it needs, how to compute its
 * findings, and how to lay those findings onto one print sheet. Adding a new
 * layout means adding a descriptor — never touching the runner, the manifest
 * plumbing, or the sheet helpers.
 *
 * `analyze` is generic in its result `T` on purpose: peta kerja returns
 * neighbours + resolved location metadata, while peta telaah spasial returns a
 * list of per-constraint verdicts. The seam must not presume a shape.
 */
import type { FeatureCollection, LayoutSheet, PluginHostApi } from "@gumi/plugin-sdk";
import type { PaperSpec } from "./paper";

/** `[minLng, minLat, maxLng, maxLat]` — the area of interest a run is scoped to. */
export type BBox = [number, number, number, number];

/** Parameter values collected by the host-rendered geoprocessor dialog. */
export interface TemplateParams {
  /** Paper size id (see `PAPER_SIZES`), e.g. `"A4"` / `"A3"`. */
  paper: string;
  orientation: "landscape" | "portrait";
  /** Print scale denominator — the `n` in `Skala 1 : n`. */
  scale: number;
  /** Show a raster basemap under the vectors (telaah: optional; peta kerja: on). */
  basemap: boolean;
  /** Template-specific extras (berkas fields, constraint toggles, …). */
  [key: string]: unknown;
}

/**
 * Ingest adapters (#292, built in #299). `selection` always exists — it needs no
 * egress. `postgis` and `mvt` ride the gated `net` capability, so they are
 * optional and must be feature-detected before use.
 */
export interface IngestAdapters {
  /** The features the user selected in gumi — the subject of both templates. */
  selection(): Promise<FeatureCollection>;
  /** AOI-scoped GeoJSON from the PostGIS HTTP front (#302). */
  postgis?(collection: string, aoi: BBox): Promise<FeatureCollection>;
  /** AOI-bounded MVT tiles decoded to GeoJSON. */
  mvt?(urlTemplate: string, aoi: BBox): Promise<FeatureCollection>;
}

/** Everything a template is handed for one run. */
export interface TemplateIo {
  host: PluginHostApi;
  /**
   * The active project id, resolved before `analyze` runs. `buildSheet` is
   * synchronous and every host call is async across the membrane, so anything
   * the sheet needs from the host must be resolved ahead of it.
   */
  projectId: string | null;
  params: TemplateParams;
  paper: PaperSpec;
  /** Derived from the subject's extent. */
  aoi: BBox;
  /** The selected feature(s) — resolved before `analyze` runs. */
  subject: FeatureCollection;
  load: IngestAdapters;
}

/**
 * One layout template. `T` is whatever `analyze` produced; `buildSheet` is the
 * only place that knows how to draw it.
 */
export interface LandcatTemplate<T = unknown> {
  /** Raw id — the host namespaces it to `landcat-gumi.<id>`. */
  id: string;
  /** Display title; also the generated layout's name. */
  title: string;
  /** Declares which adapters this template needs, for pre-flight checks. */
  inputs: {
    subject: "selection";
    overlays: Array<"postgis" | "mvt">;
  };
  /** Gather + compute. Returns whatever `buildSheet` needs. */
  analyze(io: TemplateIo): Promise<T>;
  /** Compose one print sheet from the analysis. */
  buildSheet(analysis: T, io: TemplateIo): LayoutSheet;
}
