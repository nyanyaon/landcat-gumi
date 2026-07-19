/**
 * Small geometry predicates (#300).
 *
 * The gp worker's fixed op set has no "contains"/"within", and `intersect`
 * **drops properties** — so resolving *which admin area a parcel sits in*, where
 * the whole point is to read that area's attributes, has to be done here.
 */
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry } from "@gumi/plugin-sdk";

export type Point = [number, number];

/** Every outer ring of a (Multi)Polygon, ignoring holes. */
function outerRings(geometry: Geometry | null): Point[][] {
  if (!geometry) return [];
  if (geometry.type === "Polygon") {
    const ring = (geometry.coordinates as Point[][])[0];
    return ring ? [ring] : [];
  }
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as Point[][][]).map((poly) => poly[0]!).filter(Boolean);
  }
  return [];
}

/** Holes of a (Multi)Polygon. */
function holes(geometry: Geometry | null): Point[][] {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return (geometry.coordinates as Point[][]).slice(1);
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as Point[][][]).flatMap((poly) => poly.slice(1));
  }
  return [];
}

/** Ray-casting point-in-ring test. Boundary cases resolve arbitrarily but consistently. */
export function pointInRing(pt: Point, ring: Point[]): boolean {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    const straddles = yi > y !== yj > y;
    if (straddles && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Inside an outer ring and not inside any hole. */
export function pointInGeometry(pt: Point, geometry: Geometry | null): boolean {
  if (!outerRings(geometry).some((ring) => pointInRing(pt, ring))) return false;
  return !holes(geometry).some((hole) => pointInRing(pt, hole));
}

/** The first feature whose polygon contains `pt` — properties intact. */
export function featureContaining(
  fc: FeatureCollection,
  pt: Point,
): Feature<Geometry, GeoJsonProperties> | null {
  for (const f of fc.features) {
    if (pointInGeometry(pt, f.geometry)) return f as Feature<Geometry, GeoJsonProperties>;
  }
  return null;
}

/** Centroid of every coordinate in a collection — good enough to place a lookup point. */
export function centroidOf(fc: FeatureCollection): Point | null {
  let sx = 0;
  let sy = 0;
  let n = 0;
  const visit = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === "number" && typeof c[1] === "number") {
      sx += c[0] as number;
      sy += c[1] as number;
      n += 1;
      return;
    }
    for (const part of c) visit(part);
  };
  for (const f of fc.features) {
    const g = f.geometry as { coordinates?: unknown } | null;
    if (g && "coordinates" in g) visit(g.coordinates);
  }
  return n > 0 ? [sx / n, sy / n] : null;
}

/** Read the first present property from a list of candidate field names. */
export function readField(
  props: GeoJsonProperties | null | undefined,
  candidates: string[],
): string {
  if (!props) return "";
  for (const key of candidates) {
    const v = (props as Record<string, unknown>)[key];
    if (v !== undefined && v !== null && String(v).length > 0) return String(v);
  }
  return "";
}
