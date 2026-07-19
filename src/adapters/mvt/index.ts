/**
 * The MVT ingest adapter (#292, #299).
 *
 * MVT is an EXTERNAL reference layer here (kawasan hutan, garis pantai — not our
 * PostGIS). Tiles are fetched over the gated `net` proxy, decoded to GeoJSON in
 * the sandbox, and handed back as one merged collection.
 *
 * Strictly **AOI-bounded**: never a tile pyramid. The zoom is chosen so the AOI
 * fits inside `maxTiles`, keeping the run well within the proxy's 60 req/min and
 * 8 MiB-per-response budget.
 */
import type { Feature, FeatureCollection, Geometry, GeoJsonProperties, PluginHostApi } from "@gumi/plugin-sdk";
import { MVT_TEMPLATE, isConfigured } from "../../config";
import type { BBox } from "../../framework/types";
import { decodeTile, featureCollection, type TileCoord } from "./decode";
import { toBytes } from "../utf8";

/** Tiles per run. Well under the 60 req/min ceiling, with room for other pulls. */
export const DEFAULT_MAX_TILES = 12;
export const MIN_ZOOM = 0;
export const MAX_ZOOM = 18;

export function lngToTileX(lng: number, z: number): number {
  return ((lng + 180) / 360) * Math.pow(2, z);
}

export function latToTileY(lat: number, z: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clamped * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z);
}

/** Every tile covering `aoi` at zoom `z`. */
export function tilesForBBox(aoi: BBox, z: number): TileCoord[] {
  const max = Math.pow(2, z) - 1;
  const clamp = (n: number): number => Math.max(0, Math.min(max, n));
  const x0 = clamp(Math.floor(lngToTileX(aoi[0], z)));
  const x1 = clamp(Math.floor(lngToTileX(aoi[2], z)));
  // Tile Y grows southward, so the north edge (max lat) yields the smaller y.
  const y0 = clamp(Math.floor(latToTileY(aoi[3], z)));
  const y1 = clamp(Math.floor(latToTileY(aoi[1], z)));

  const out: TileCoord[] = [];
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += 1) out.push({ z, x, y });
  }
  return out;
}

/** The highest zoom whose tile cover for `aoi` still fits in `maxTiles`. */
export function pickZoom(aoi: BBox, maxTiles = DEFAULT_MAX_TILES): number {
  for (let z = MAX_ZOOM; z >= MIN_ZOOM; z -= 1) {
    if (tilesForBBox(aoi, z).length <= maxTiles) return z;
  }
  return MIN_ZOOM;
}

export function tileUrl(template: string, tile: TileCoord): string {
  return template
    .replace("{z}", String(tile.z))
    .replace("{x}", String(tile.x))
    .replace("{y}", String(tile.y));
}

export interface MvtOptions {
  /** Restrict decoding to these source-layer names. */
  layers?: string[];
  maxTiles?: number;
  /** Override the configured template (mainly for tests). */
  template?: string;
}

/**
 * Fetch + decode every tile covering the AOI. A tile that 404s or fails to
 * decode is skipped rather than failing the whole run — reference coverage is
 * often partial, and a missing context tile must not block a work map.
 */
export async function fetchMvt(
  host: PluginHostApi,
  aoi: BBox,
  opts: MvtOptions = {},
): Promise<FeatureCollection> {
  if (!host.net) {
    throw new Error(
      "Kapabilitas jaringan tidak tersedia — manifest belum mendeklarasikan permissions.network, atau izin ditolak.",
    );
  }
  const template = opts.template ?? MVT_TEMPLATE;
  if (!isConfigured(template)) {
    throw new Error("MVT_TEMPLATE belum dikonfigurasi (lihat src/config.ts).");
  }

  const z = pickZoom(aoi, opts.maxTiles ?? DEFAULT_MAX_TILES);
  const tiles = tilesForBBox(aoi, z);

  const features: Feature<Geometry, GeoJsonProperties>[] = [];
  for (const tile of tiles) {
    try {
      const res = await host.net.fetch(tileUrl(template, tile), { method: "GET" });
      if (res.status === 404 || res.status === 204) continue;
      if (res.status < 200 || res.status >= 300) continue;
      const body = toBytes(res.body); // array-like across the membrane
      if (body.length === 0) continue;
      features.push(...decodeTile(body, tile, { layers: opts.layers }));
    } catch {
      // Skip the tile; partial reference cover is expected and tolerable.
    }
  }
  return featureCollection(features);
}

export { decodeTile, tileToLngLat, type TileCoord } from "./decode";
