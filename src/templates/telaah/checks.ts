/**
 * Constraint checks and the `Hasil Analisis` verdict engine (#296, #301).
 *
 * Each constraint is a descriptor: where its features come from, how to test
 * them against the requested parcel, and the two sentences it can produce —
 * *clear and clean* or a finding carrying overlap area and the affected ids.
 * Adding a constraint is one more entry in `CHECKS`.
 *
 * The engine only ever writes **mechanical** verdicts. Legal narrative (enclave
 * per SK, court rulings, klaim masyarakat) is appended by the operator: landcat
 * must never fabricate a citation.
 */
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry } from "@gumi/plugin-sdk";
import type { TemplateIo } from "../../framework/types";
import { groupThousands } from "../../framework/sheet";
import { pointInGeometry, readField } from "../../framework/geo";
import { COLLECTIONS, FIELDS } from "../../config";

/** How a constraint is tested against the subject. */
export type CheckMode =
  /** Polygon overlap; reports area + affected ids. */
  | "overlap"
  /** Polygon overlap whose purpose is to NAME the class hit (RTRW, kawasan hutan). */
  | "classify"
  /** Is the subject on/inside these features at all (rivers, coastline)? */
  | "presence";

export interface HitDetail {
  areaM2: number;
  classes: string[];
  ids: string[];
  count: number;
}

export interface ConstraintCheck {
  id: string;
  /** Label used in verdicts and the legend. */
  label: string;
  collections: string[];
  source: "postgis" | "mvt";
  mode: CheckMode;
  /** Property names that name the class hit, tried in order. */
  classFields?: string[];
  /** Property names identifying an affected feature (NIB), tried in order. */
  idFields?: string[];
  clear: string;
  hit: (d: HitDetail) => string;
}

export interface CheckResult {
  check: ConstraintCheck;
  hit: boolean;
  detail: HitDetail;
  sentence: string;
  /** The layer could not be fetched — stated plainly rather than passed as clean. */
  unavailable: boolean;
}

const m2 = (n: number): string => `${groupThousands(n)} m²`;
const list = (xs: string[], max = 12): string =>
  xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} dan ${xs.length - max} lainnya`;

/**
 * The v1 constraint set (#296). Order is the printed order of `Hasil Analisis`.
 */
export const CHECKS: ConstraintCheck[] = [
  {
    id: "kawasan-hutan",
    label: "Kawasan Hutan",
    collections: [COLLECTIONS.kawasanHutan],
    source: "postgis",
    mode: "classify",
    classFields: [...FIELDS.kelas],
    clear: "Kawasan hutan clear and clean.",
    hit: (d) => `Bidang permohonan berada dalam Kawasan Hutan (${list(d.classes)}) seluas ${m2(d.areaM2)}.`,
  },
  {
    id: "pippib",
    label: "PIPPIB",
    collections: [COLLECTIONS.pippib],
    source: "postgis",
    mode: "overlap",
    clear: "Kawasan PIPPIB clear and clean.",
    hit: (d) => `Bidang permohonan beririsan dengan PIPPIB seluas ${m2(d.areaM2)}.`,
  },
  {
    id: "persil-kkp",
    label: "Persil Terdaftar KKP",
    collections: [COLLECTIONS.bidangTerdaftar],
    source: "postgis",
    mode: "overlap",
    idFields: [...FIELDS.nib],
    clear: "Areal tidak terindikasi tumpang tindih dengan Persil Terdaftar KKP.",
    hit: (d) =>
      `Areal terindikasi tumpang tindih dengan Persil Terdaftar KKP (NIB ${list(d.ids)}) seluas ${m2(d.areaM2)}.`,
  },
  {
    id: "hgu-kkp",
    label: "HGU Terdaftar KKP",
    collections: [COLLECTIONS.hguTerdaftar],
    source: "postgis",
    mode: "overlap",
    idFields: [...FIELDS.nib],
    clear: "Areal tidak terindikasi tumpang tindih dengan HGU Terdaftar KKP.",
    hit: (d) => `Areal terindikasi tumpang tindih dengan HGU Terdaftar KKP seluas ${m2(d.areaM2)}.`,
  },
  {
    id: "rtrw",
    label: "RTRW / Pola Ruang",
    collections: [COLLECTIONS.rtrw],
    source: "postgis",
    mode: "classify",
    classFields: [...FIELDS.kelas],
    clear: "Pola ruang RTRW tidak teridentifikasi pada bidang permohonan.",
    hit: (d) => `Bidang permohonan tata ruang nya berupa ${list(d.classes)}.`,
  },
  {
    id: "lsd",
    label: "Lahan Sawah Dilindungi (LSD)",
    collections: [COLLECTIONS.lsd],
    source: "postgis",
    mode: "overlap",
    clear: "Bidang permohonan tidak beririsan dengan Lahan Sawah Dilindungi (LSD).",
    hit: (d) => `Bidang permohonan beririsan dengan Lahan Sawah Dilindungi (LSD) seluas ${m2(d.areaM2)}.`,
  },
  {
    id: "lp2b",
    label: "LP2B",
    collections: [COLLECTIONS.lp2b],
    source: "postgis",
    mode: "overlap",
    clear: "Bidang permohonan tidak beririsan dengan LP2B.",
    hit: (d) => `Bidang permohonan beririsan dengan LP2B seluas ${m2(d.areaM2)}.`,
  },
  {
    id: "aset-pemda",
    label: "Aset Pemda",
    collections: [COLLECTIONS.asetPemda],
    source: "postgis",
    mode: "overlap",
    clear: "Tidak terindikasi tumpang tindih dengan Aset Pemda.",
    hit: (d) => `Terindikasi tumpang tindih dengan Aset Pemda seluas ${m2(d.areaM2)}.`,
  },
  {
    id: "sungai-pantai",
    label: "Sungai / Garis Pantai",
    collections: [COLLECTIONS.sungai, COLLECTIONS.garisPantai],
    source: "postgis",
    mode: "presence",
    clear: "Bidang permohonan tidak berada di sungai dan di luar garis pantai.",
    hit: () => "Bidang permohonan terindikasi berada di sungai dan/atau melewati garis pantai.",
  },
];

/* --------------------------------------------------------------- helpers */

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const fc = (features: Feature<Geometry, GeoJsonProperties>[]): FeatureCollection => ({
  type: "FeatureCollection",
  features,
});

/**
 * Cap on pairwise `gp.run("intersect")` calls per constraint. Each is an RPC to
 * the host worker, so an unbounded overlay would stall the run; truncation is
 * reported rather than hidden.
 */
export const MAX_PAIRWISE = 40;

/** Does any vertex of `fcA` fall inside `geometry`? Approximate, for line layers. */
function anyVertexInside(fcA: FeatureCollection, geometry: Geometry | null): boolean {
  for (const f of fcA.features) {
    const g = f.geometry as { coordinates?: unknown } | null;
    if (!g || !("coordinates" in g)) continue;
    let found = false;
    const visit = (c: unknown): void => {
      if (found || !Array.isArray(c)) return;
      if (typeof c[0] === "number" && typeof c[1] === "number") {
        if (pointInGeometry([c[0] as number, c[1] as number], geometry)) found = true;
        return;
      }
      for (const part of c) visit(part);
    };
    visit(g.coordinates);
    if (found) return true;
  }
  return false;
}

/**
 * Intersect the subject against each overlay feature in turn.
 *
 * Pairwise because `gp.run("intersect")` returns **geometry only** — running it
 * once over the whole overlay would lose the very attributes (NIB, class) the
 * verdict has to name. Properties are re-attached here from the source feature:
 * that is the "rejoin" the cheat-sheet warns about.
 */
export async function overlapDetail(
  io: TemplateIo,
  subject: FeatureCollection,
  overlay: FeatureCollection,
  check: ConstraintCheck,
): Promise<{ detail: HitDetail; truncated: boolean }> {
  const classes = new Set<string>();
  const ids = new Set<string>();
  const pieces: Feature<Geometry, GeoJsonProperties>[] = [];
  const candidates = overlay.features.slice(0, MAX_PAIRWISE);

  for (const feature of candidates) {
    const single = fc([feature as Feature<Geometry, GeoJsonProperties>]);
    let out: FeatureCollection = EMPTY;
    try {
      const res = await io.host.workers.gp.run("intersect", {
        layers: { subject, overlay: single },
        params: { a: "subject", b: "overlay" },
      });
      out = res.outputs[0]?.data ?? EMPTY;
    } catch {
      continue; // degenerate pair — skip, as the gp worker itself does
    }
    if (out.features.length === 0) continue;

    const props = feature.properties ?? null;
    if (check.classFields) {
      const cls = readField(props, check.classFields);
      if (cls) classes.add(cls);
    }
    if (check.idFields) {
      const id = readField(props, check.idFields);
      if (id) ids.add(id);
    }
    // Re-attach identity to the geometry-only intersection output.
    for (const piece of out.features) {
      pieces.push({ ...piece, properties: { ...(props ?? {}) } } as Feature<Geometry, GeoJsonProperties>);
    }
  }

  let areaM2 = 0;
  if (pieces.length > 0) {
    try {
      const measured = await io.host.workers.gp.run("measure", {
        layers: { pieces: fc(pieces) },
        params: { layer: "pieces" },
      });
      for (const f of measured.outputs[0]?.data.features ?? []) {
        areaM2 += Number((f.properties as Record<string, unknown> | null)?.area_m2 ?? 0);
      }
    } catch {
      areaM2 = 0;
    }
  }

  return {
    detail: { areaM2, classes: [...classes], ids: [...ids], count: pieces.length },
    truncated: overlay.features.length > candidates.length,
  };
}

/** Total area of the subject, via the gp worker's `measure` op. */
export async function subjectAreaM2(io: TemplateIo, subject: FeatureCollection): Promise<number> {
  try {
    const measured = await io.host.workers.gp.run("measure", {
      layers: { s: subject },
      params: { layer: "s" },
    });
    let total = 0;
    for (const f of measured.outputs[0]?.data.features ?? []) {
      total += Number((f.properties as Record<string, unknown> | null)?.area_m2 ?? 0);
    }
    return total;
  } catch {
    return 0;
  }
}

/** Run one constraint and produce its verdict sentence. */
export async function runCheck(
  io: TemplateIo,
  subject: FeatureCollection,
  check: ConstraintCheck,
  fetchLayer: (collection: string) => Promise<FeatureCollection | null>,
): Promise<CheckResult> {
  const parts: FeatureCollection[] = [];
  let unavailable = false;
  for (const collection of check.collections) {
    const got = await fetchLayer(collection);
    if (got === null) unavailable = true;
    else parts.push(got);
  }
  const overlay = fc(parts.flatMap((p) => p.features as Feature<Geometry, GeoJsonProperties>[]));

  if (unavailable && overlay.features.length === 0) {
    return {
      check,
      hit: false,
      unavailable: true,
      detail: { areaM2: 0, classes: [], ids: [], count: 0 },
      sentence: `${check.label}: data tidak tersedia — belum dapat ditelaah.`,
    };
  }

  if (check.mode === "presence") {
    const touches = subject.features.some((s) => anyVertexInside(overlay, s.geometry));
    const detail: HitDetail = { areaM2: 0, classes: [], ids: [], count: touches ? 1 : 0 };
    return { check, hit: touches, detail, unavailable, sentence: touches ? check.hit(detail) : check.clear };
  }

  const { detail, truncated } = await overlapDetail(io, subject, overlay, check);
  const hit = detail.count > 0;
  const base = hit ? check.hit(detail) : check.clear;
  return {
    check,
    hit,
    detail,
    unavailable,
    sentence: truncated ? `${base} (pemeriksaan dibatasi ${MAX_PAIRWISE} fitur pertama)` : base,
  };
}

/**
 * The printed `Hasil Analisis`: generated verdicts first, then the operator's
 * own narrative lines verbatim.
 */
export function buildHasilAnalisis(results: CheckResult[], catatan: string[]): string[] {
  return [...results.map((r) => r.sentence), ...catatan.filter((c) => c.trim().length > 0)];
}

/** Split the free-text `catatan` param into individual findings. */
export function parseCatatan(value: unknown): string[] {
  if (typeof value !== "string" || value.trim().length === 0) return [];
  return value
    .split(/\s*\|\s*|\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}
