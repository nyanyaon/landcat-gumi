/**
 * Adapter wiring + document write helpers (#299).
 *
 * `installAdapters` attaches the network-backed ingests onto the runner's
 * `TemplateIo.load` surface (#298 left the hook). Both are optional at runtime:
 * `net` is Gated, so a template must feature-detect before reaching for them.
 */
import type { FeatureCollection, LayerDoc, LayerStyle, PluginHostApi } from "@gumi/plugin-sdk";
import { installAdapters } from "../framework/run";
import type { BBox } from "../framework/types";
import { fetchCollection, type PostgisOptions } from "./postgis";
import { fetchMvt, type MvtOptions } from "./mvt";

/** Register the network adapters with the shared runner. Called once, on activate. */
export function installNetworkAdapters(host: PluginHostApi): void {
  installAdapters({
    postgis: (collection: string, aoi: BBox) => fetchCollection(host, collection, aoi),
    mvt: (urlTemplate: string, aoi: BBox) =>
      fetchMvt(host, aoi, { template: urlTemplate || undefined }),
  });
}

export { fetchCollection, fetchMvt };
export type { PostgisOptions, MvtOptions };

/* ------------------------------------------------------- document writes */

/**
 * Feature labels (NIB and friends) are **layer styling**, not layout elements:
 * the renderer draws `style.text.field` for every feature in the layer. Layout
 * `text` nodes live in paper space and cannot follow geometry.
 */
export interface StyledLayerOptions {
  name: string;
  style?: LayerStyle;
  /** Feature property to draw as the on-map label, e.g. `"nib"`. */
  labelField?: string;
  labelColor?: string;
  labelSize?: number;
}

/** Add a collection to the document as one styled, optionally labelled layer. */
export async function addStyledLayer(
  host: PluginHostApi,
  features: FeatureCollection,
  opts: StyledLayerOptions,
): Promise<LayerDoc> {
  const style: LayerStyle = { ...(opts.style ?? {}) };
  if (opts.labelField) {
    style.text = {
      field: opts.labelField,
      color: opts.labelColor ?? "#000000",
      size: opts.labelSize ?? 10,
    };
  }
  return host.project.addLayer({ name: opts.name, style, features });
}

/**
 * Style presets for the layers both templates draw, keyed to the legends in the
 * reference sheets (#295 peta kerja, #296 telaah).
 */
export const LAYER_STYLES: Record<string, LayerStyle> = {
  /** Deliniasi perkiraan bidang yang dimohonkan — the subject. */
  bidangDimohon: {
    stroke: { color: "#ffff00", width: 2.5, opacity: 1 },
    fill: { color: "#ffff00", opacity: 0.08 },
  },
  /** Batas bidang terdaftar (KKP). */
  bidangTerdaftar: {
    stroke: { color: "#ff00ff", width: 1, opacity: 1 },
    fill: { color: "#ff00ff", opacity: 0 },
  },
  hguTerdaftar: {
    stroke: { color: "#e8e800", width: 1, opacity: 1 },
    fill: { color: "#e8e800", opacity: 0 },
  },
  kawasanHutan: {
    stroke: { color: "#1f7a1f", width: 1, opacity: 1 },
    fill: { color: "#1f7a1f", opacity: 0.25 },
  },
  lp2bLsd: {
    stroke: { color: "#33cc33", width: 1, opacity: 1 },
    fill: { color: "#33cc33", opacity: 0.2 },
  },
  garisPantai: { stroke: { color: "#0066ff", width: 1, opacity: 1 } },
  sungai: { stroke: { color: "#00b7ff", width: 1, opacity: 1 } },
  jalan: { stroke: { color: "#ff0000", width: 1, opacity: 1 } },
  asetPemda: {
    stroke: { color: "#c8a05a", width: 1, opacity: 1 },
    fill: { color: "#e8d8b0", opacity: 0.5 },
  },
};
