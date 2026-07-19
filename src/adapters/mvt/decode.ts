/**
 * Mapbox Vector Tile → GeoJSON (#299).
 *
 * gumi's engine has no vector-tile support and plugins cannot mount a canvas,
 * so MVT can only be consumed by decoding tiles to GeoJSON in the sandbox and
 * pushing the features into the document (#292). This is that decoder.
 *
 * Wire layout (vector_tile.proto v2):
 *   Tile    { 3: layers }
 *   Layer   { 15: version, 1: name, 2: features, 3: keys, 4: values, 5: extent }
 *   Feature { 1: id, 2: tags (packed), 3: type, 4: geometry (packed) }
 *   Value   { 1: string, 2: float, 3: double, 4: int64, 5: uint64, 6: sint64, 7: bool }
 *
 * Geometry is a command stream: `CommandInteger = (id & 0x7) | (count << 3)`
 * with zigzag parameter pairs. Coordinates are tile-local `[0, extent]` and are
 * projected back to lng/lat with the inverse Web Mercator for the tile.
 */
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry } from "@gumi/plugin-sdk";
import { PbfReader } from "./pbf";

const CMD_MOVE_TO = 1;
const CMD_LINE_TO = 2;
const CMD_CLOSE_PATH = 7;

const GEOM_POINT = 1;
const GEOM_LINESTRING = 2;
const GEOM_POLYGON = 3;

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

interface RawFeature {
  id?: number;
  type: number;
  tags: number[];
  geometry: number[];
}

interface RawLayer {
  name: string;
  extent: number;
  keys: string[];
  values: unknown[];
  features: RawFeature[];
}

/* ------------------------------------------------------------ projection */

/** Inverse Web Mercator: tile-local coordinates → `[lng, lat]`. */
export function tileToLngLat(
  px: number,
  py: number,
  tile: TileCoord,
  extent: number,
): [number, number] {
  const scale = Math.pow(2, tile.z);
  const lng = ((tile.x + px / extent) / scale) * 360 - 180;
  const n = Math.PI - 2 * Math.PI * ((tile.y + py / extent) / scale);
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lng, lat];
}

/* --------------------------------------------------------------- parsing */

function readValue(r: PbfReader): unknown {
  let value: unknown = null;
  r.readFields((tag, wire, reader) => {
    if (tag === 1) value = reader.readString();
    else if (tag === 2) value = reader.readFloat();
    else if (tag === 3) value = reader.readDouble();
    else if (tag === 4 || tag === 5) value = reader.readVarint();
    else if (tag === 6) value = reader.readSVarint();
    else if (tag === 7) value = reader.readBoolean();
    else reader.skip(wire);
  });
  return value;
}

function readFeature(r: PbfReader): RawFeature {
  const f: RawFeature = { type: 0, tags: [], geometry: [] };
  r.readFields((tag, wire, reader) => {
    if (tag === 1) f.id = reader.readVarint();
    else if (tag === 2) f.tags = reader.readPackedVarints();
    else if (tag === 3) f.type = reader.readVarint();
    else if (tag === 4) f.geometry = reader.readPackedVarints();
    else reader.skip(wire);
  });
  return f;
}

function readLayer(r: PbfReader): RawLayer {
  const layer: RawLayer = { name: "", extent: 4096, keys: [], values: [], features: [] };
  r.readFields((tag, wire, reader) => {
    if (tag === 1) layer.name = reader.readString();
    else if (tag === 2) layer.features.push(readFeature(reader.readMessage()));
    else if (tag === 3) layer.keys.push(reader.readString());
    else if (tag === 4) layer.values.push(readValue(reader.readMessage()));
    else if (tag === 5) layer.extent = reader.readVarint();
    else reader.skip(wire);
  });
  return layer;
}

/* -------------------------------------------------------------- geometry */

/** Decode the command stream into rings of tile-local points. */
function decodeRings(geometry: number[]): Array<Array<[number, number]>> {
  const rings: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  let x = 0;
  let y = 0;
  let i = 0;

  while (i < geometry.length) {
    const cmdInt = geometry[i]!;
    i += 1;
    const cmd = cmdInt & 0x7;
    const count = Math.floor(cmdInt / 8);

    if (cmd === CMD_CLOSE_PATH) {
      if (current.length > 0) current.push([current[0]![0], current[0]![1]]);
      continue;
    }
    for (let n = 0; n < count && i + 1 < geometry.length + 1; n += 1) {
      const dxRaw = geometry[i]!;
      const dyRaw = geometry[i + 1]!;
      i += 2;
      x += dxRaw % 2 === 1 ? (dxRaw + 1) / -2 : dxRaw / 2;
      y += dyRaw % 2 === 1 ? (dyRaw + 1) / -2 : dyRaw / 2;
      if (cmd === CMD_MOVE_TO) {
        if (current.length > 0) rings.push(current);
        current = [[x, y]];
      } else if (cmd === CMD_LINE_TO) {
        current.push([x, y]);
      }
    }
  }
  if (current.length > 0) rings.push(current);
  return rings;
}

/** Shoelace signed area — sign tells exterior (positive) from hole (negative). */
function signedArea(ring: Array<[number, number]>): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i]!;
    const [x2, y2] = ring[i + 1]!;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Force a ring's winding so GeoJSON gets CCW exteriors / CW holes (RFC 7946). */
function orient(ring: Array<[number, number]>, wantPositive: boolean): Array<[number, number]> {
  const positive = signedArea(ring) > 0;
  return positive === wantPositive ? ring : ring.slice().reverse();
}

function toGeometry(
  raw: RawFeature,
  tile: TileCoord,
  extent: number,
): Geometry | null {
  const ringsTile = decodeRings(raw.geometry);
  if (ringsTile.length === 0) return null;
  const rings = ringsTile.map((ring) => ring.map(([px, py]) => tileToLngLat(px, py, tile, extent)));

  if (raw.type === GEOM_POINT) {
    const pts = rings.flat();
    if (pts.length === 0) return null;
    return pts.length === 1
      ? { type: "Point", coordinates: pts[0]! }
      : { type: "MultiPoint", coordinates: pts };
  }

  if (raw.type === GEOM_LINESTRING) {
    const lines = rings.filter((r) => r.length >= 2);
    if (lines.length === 0) return null;
    return lines.length === 1
      ? { type: "LineString", coordinates: lines[0]! }
      : { type: "MultiLineString", coordinates: lines };
  }

  if (raw.type === GEOM_POLYGON) {
    // A ring whose tile-space area is positive starts a new polygon; negative
    // rings are holes belonging to the polygon opened before them.
    const polygons: Array<Array<Array<[number, number]>>> = [];
    ringsTile.forEach((tileRing, idx) => {
      const lngLatRing = rings[idx]!;
      if (lngLatRing.length < 4) return;
      if (signedArea(tileRing) > 0 || polygons.length === 0) {
        polygons.push([orient(lngLatRing, true)]);
      } else {
        polygons[polygons.length - 1]!.push(orient(lngLatRing, false));
      }
    });
    if (polygons.length === 0) return null;
    return polygons.length === 1
      ? { type: "Polygon", coordinates: polygons[0]! }
      : { type: "MultiPolygon", coordinates: polygons };
  }

  return null;
}

/* ----------------------------------------------------------------- public */

export interface DecodeOptions {
  /** Only decode these layer names; omit for all. */
  layers?: string[];
}

/** Decode one tile's bytes into GeoJSON features in lng/lat. */
export function decodeTile(
  bytes: Uint8Array,
  tile: TileCoord,
  opts: DecodeOptions = {},
): Feature<Geometry, GeoJsonProperties>[] {
  const out: Feature<Geometry, GeoJsonProperties>[] = [];
  const reader = new PbfReader(bytes);

  reader.readFields((tag, wire, r) => {
    if (tag !== 3) {
      r.skip(wire);
      return;
    }
    const layer = readLayer(r.readMessage());
    if (opts.layers && !opts.layers.includes(layer.name)) return;

    for (const raw of layer.features) {
      const geometry = toGeometry(raw, tile, layer.extent || 4096);
      if (!geometry) continue;

      const properties: GeoJsonProperties = { _layer: layer.name };
      for (let i = 0; i + 1 < raw.tags.length; i += 2) {
        const key = layer.keys[raw.tags[i]!];
        if (key !== undefined) properties[key] = layer.values[raw.tags[i + 1]!] ?? null;
      }
      out.push({
        type: "Feature",
        id: raw.id,
        geometry,
        properties,
      } as Feature<Geometry, GeoJsonProperties>);
    }
  });

  return out;
}

export function featureCollection(features: Feature<Geometry, GeoJsonProperties>[]): FeatureCollection {
  return { type: "FeatureCollection", features };
}
