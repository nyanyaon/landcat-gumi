/**
 * The PostGIS ingest adapter (#292, #299).
 *
 * PostGIS is NOT reachable directly: the sandbox has no sockets, only the gated
 * `net` capability — an allowlisted, cookieless HTTP proxy. So the DB sits
 * behind an HTTP→GeoJSON front (#302) and this adapter speaks that contract:
 *
 *   GET <POSTGIS_BASE>/<collection>/items?bbox=minx,miny,maxx,maxy&limit=<n>
 *   → GeoJSON FeatureCollection
 *
 * Every pull is **AOI-bounded** — the proxy caps responses at 8 MiB and 60
 * requests/minute, so unbounded collection fetches are not an option.
 */
import type { FeatureCollection, PluginHostApi } from "@gumi/plugin-sdk";
import { POSTGIS_BASE, isConfigured } from "../config";
import { utf8Decode, toBytes } from "./utf8";
import type { BBox } from "../framework/types";

/** Response cap the host enforces (8 MiB); we surface a clear error near it. */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

/** Default feature cap per request — keeps a dense AOI inside the byte budget. */
export const DEFAULT_LIMIT = 5000;

export interface PostgisOptions {
  limit?: number;
  /** Extra query params (CQL filter, properties, …) appended verbatim. */
  query?: Record<string, string>;
}

export function itemsUrl(collection: string, aoi: BBox, opts: PostgisOptions = {}): string {
  const params = [
    `bbox=${aoi.map((n) => n.toFixed(7)).join(",")}`,
    `limit=${opts.limit ?? DEFAULT_LIMIT}`,
  ];
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    params.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }
  return `${POSTGIS_BASE}/${encodeURIComponent(collection)}/items?${params.join("&")}`;
}

/**
 * Fetch one collection, AOI-scoped, as GeoJSON.
 *
 * `net` is Gated and only present when the manifest declared an allowlist, so
 * callers must feature-detect (`if (host.net)`) — mirrored here with a clear
 * error rather than a `TypeError` on undefined.
 */
export async function fetchCollection(
  host: PluginHostApi,
  collection: string,
  aoi: BBox,
  opts: PostgisOptions = {},
): Promise<FeatureCollection> {
  if (!host.net) {
    throw new Error(
      "Kapabilitas jaringan tidak tersedia — manifest belum mendeklarasikan permissions.network, atau izin ditolak.",
    );
  }
  if (!isConfigured(POSTGIS_BASE)) {
    throw new Error("POSTGIS_BASE belum dikonfigurasi (lihat src/config.ts).");
  }

  const url = itemsUrl(collection, aoi, opts);
  const res = await host.net.fetch(url, { method: "GET", headers: { accept: "application/geo+json" } });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`PostGIS ${collection}: HTTP ${res.status}`);
  }
  // The membrane marshals the declared Uint8Array across as an array-like
  // object, so normalise before touching `.length` or decoding.
  const body = toBytes(res.body);
  if (body.length >= MAX_RESPONSE_BYTES) {
    throw new Error(
      `PostGIS ${collection}: respons ${body.length} byte mencapai batas 8 MiB — perkecil AOI atau turunkan limit.`,
    );
  }

  // No TextDecoder in the sandbox — decode the bytes ourselves before parsing.
  const parsed = JSON.parse(utf8Decode(body)) as unknown;
  return asFeatureCollection(parsed, collection);
}

/** Accept a FeatureCollection or a bare Feature array; reject anything else loudly. */
export function asFeatureCollection(value: unknown, label: string): FeatureCollection {
  if (Array.isArray(value)) {
    return { type: "FeatureCollection", features: value as FeatureCollection["features"] };
  }
  const v = value as { type?: string; features?: unknown } | null;
  if (v && v.type === "FeatureCollection" && Array.isArray(v.features)) {
    return v as FeatureCollection;
  }
  throw new Error(`PostGIS ${label}: respons bukan GeoJSON FeatureCollection.`);
}
