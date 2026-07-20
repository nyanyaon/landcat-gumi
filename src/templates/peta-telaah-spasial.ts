/**
 * PETA TELAAH SPASIAL — the spatial review sheet (#296).
 *
 * This is the template that carries the original brief end to end: select a
 * parcel → load data → **spatial intersection** → write the analysis onto the
 * layout. Its `Hasil Analisis` is generated from the constraint checks; the
 * operator appends the legal narrative (enclave per SK, court rulings, klaim
 * masyarakat) via the `catatan` parameter — landcat never invents a citation.
 *
 * Differs from peta kerja on nearly every axis, which is the point: it proves
 * the template seam carries genuinely different layouts, not a re-skin.
 */
import type { FeatureCollection, LayoutNode } from "@gumi/plugin-sdk";
import { register } from "../framework/registry";
import type { LandcatTemplate, TemplateIo } from "../framework/types";
import {
  box,
  groupThousands,
  legend,
  mapFrame,
  northArrow,
  numberedList,
  pageLayout,
  scaleBar,
  sheet,
  stack,
  text,
  type LegendEntry,
  type Rect,
} from "../framework/sheet";
import { centroidOf, featureContaining, readField } from "../framework/geo";
import { addStyledLayer, LAYER_STYLES } from "../adapters";
import { COLLECTIONS, FIELDS } from "../config";
import {
  CHECKS,
  buildHasilAnalisis,
  parseCatatan,
  runCheck,
  subjectAreaM2,
  type CheckResult,
} from "./telaah/checks";
import type { Lokasi } from "./peta-kerja";

export interface TelaahAnalysis {
  results: CheckResult[];
  findings: string[];
  lokasi: Lokasi;
  luasM2: number;
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

const petaTelaah: LandcatTemplate<TelaahAnalysis> = {
  id: "peta-telaah-spasial",
  title: "Peta Telaah Spasial",
  inputs: { subject: "selection", overlays: ["postgis", "mvt"] },

  async analyze(io) {
    const subject = io.subject;

    // One fetch per collection, memoised: several checks share a layer, and the
    // net proxy is rate-limited (60/min).
    const cache = new Map<string, FeatureCollection | null>();
    const fetchLayer = async (collection: string): Promise<FeatureCollection | null> => {
      if (cache.has(collection)) return cache.get(collection)!;
      let value: FeatureCollection | null = null;
      if (io.load.postgis) {
        try {
          value = await io.load.postgis(collection, io.aoi);
        } catch {
          value = null;
        }
      }
      cache.set(collection, value);
      return value;
    };

    const results: CheckResult[] = [];
    for (const check of CHECKS) {
      results.push(await runCheck(io, subject, check, fetchLayer));
    }

    // Location, derived the same way peta kerja derives it.
    const admin = (await fetchLayer(COLLECTIONS.admin)) ?? EMPTY;
    const centre = centroidOf(subject);
    const adminFeature = centre ? featureContaining(admin, centre) : null;
    const props = adminFeature?.properties ?? null;
    const lokasi: Lokasi = {
      desa: readField(props, [...FIELDS.desa]),
      kecamatan: readField(props, [...FIELDS.kecamatan]),
      kabupaten: readField(props, [...FIELDS.kabupaten]),
      provinsi: readField(props, [...FIELDS.provinsi]),
    };

    const luasParam = Number(io.params.luasM2);
    const luasM2 = Number.isFinite(luasParam) && luasParam > 0 ? luasParam : await subjectAreaM2(io, subject);

    // Draw the constraint layers that actually matter, then the subject on top.
    for (const result of results) {
      if (!result.hit) continue;
      const layerFc = cache.get(result.check.collections[0]!) ?? null;
      if (!layerFc || layerFc.features.length === 0) continue;
      await addStyledLayer(io.host, layerFc, {
        name: result.check.label,
        style: STYLE_FOR[result.check.id] ?? LAYER_STYLES.kawasanHutan,
      });
    }
    await addStyledLayer(io.host, subject, {
      name: "Bidang Permohonan",
      style: LAYER_STYLES.bidangDimohon,
      labelField: FIELDS.nib[0],
      labelColor: "#b8a000",
    });
    await io.host.history.commit("Peta Telaah: siapkan layer");

    const findings = buildHasilAnalisis(results, parseCatatan(io.params.catatan));
    return { results, findings, lokasi, luasM2 };
  },

  buildSheet(analysis, io) {
    const p = io.paper;
    const l = pageLayout(p, { margin: 8, columnFrac: 0.29 });
    const params = io.params as Record<string, unknown>;
    const children: LayoutNode[] = [];

    // Map frame: bordered, with the labelled coordinate grid the sample carries.
    children.push(box("map-box", l.map));
    children.push(
      mapFrame("mf", l.map, {
        sourceFileId: io.projectId,
        center: [(io.aoi[0] + io.aoi[2]) / 2, (io.aoi[1] + io.aoi[3]) / 2],
        scale: io.params.scale,
        grid: true,
        gridMode: "metric",
      }),
    );

    const [title, scaleRow, legendRow, hasil] = stack(
      l.column.x,
      l.column.y,
      l.column.w,
      [34, 26, 62, l.column.h - 34 - 26 - 62],
    ) as [Rect, Rect, Rect, Rect];

    children.push(...titleBox(title, analysis, params));
    children.push(...scaleBox(scaleRow, io.params.scale));
    children.push(...legendBox(legendRow));
    children.push(...hasilBox(hasil, analysis.findings));

    return sheet({ id: "peta-telaah-spasial", paper: p, children });
  },
};

/* ------------------------------------------------------------ column boxes */

function titleBox(r: Rect, a: TelaahAnalysis, params: Record<string, unknown>): LayoutNode[] {
  const jenis = String(params.jenisPermohonan ?? "Telaah Spasial");
  const pemohon = String(params.pemohon ?? "");
  const lines = [
    jenis,
    pemohon,
    `Luas Permohonan ${groupThousands(a.luasM2)} m2`,
    `Berlokasi di Desa ${a.lokasi.desa} Kecamatan ${a.lokasi.kecamatan}`,
    `Kabupaten ${a.lokasi.kabupaten} Provinsi ${a.lokasi.provinsi}`,
  ].filter((s) => s.trim().length > 0);
  return [
    box("title-box", r),
    text("title", lines.join("\n"), { x: r.x + 1, y: r.y + 2, w: r.w - 2, h: r.h - 4 }, {
      size: 2.4,
      align: "center",
    }),
  ];
}

/** Unlike peta kerja, telaah carries BOTH a graphic scale bar and the text scale. */
function scaleBox(r: Rect, scale: number): LayoutNode[] {
  return [
    box("scale-box", r),
    northArrow("na", { x: r.x + r.w / 2 - 6, y: r.y + 1, w: 12, h: 12 }, "mf"),
    scaleBar("sb", { x: r.x + 4, y: r.y + 14, w: r.w - 8, h: 6 }, "mf"),
    text("scale", `Skala 1 : ${groupThousands(scale)}`, { x: r.x, y: r.y + 20, w: r.w, h: 5 }, {
      size: 2.6,
      align: "center",
    }),
  ];
}

const SYMBOL_ENTRIES: LegendEntry[] = [
  { name: "Garis Pantai", color: "#0066ff", kind: "line" },
  { name: "Batas Administrasi", color: "#000000", kind: "line" },
  { name: "Bidang Permohonan", color: "#ffff00", kind: "polygon" },
  { name: "Persil Terdaftar KKP", color: "#ff9900", kind: "polygon" },
  { name: "HGU Terdaftar KKP", color: "#e8e800", kind: "polygon" },
  { name: "PIPPIB", color: "#33cc33", kind: "polygon" },
  { name: "LP2B / LSD", color: "#66cc66", kind: "polygon" },
  { name: "Aset Pemda", color: "#e8d8b0", kind: "polygon" },
];

/** The sample's right-hand legend column: Kawasan Hutan function classes. */
const HUTAN_ENTRIES: LegendEntry[] = [
  { name: "Hutan Lindung", color: "#1f7a1f", kind: "polygon" },
  { name: "Hutan Produksi Terbatas", color: "#90ee90", kind: "polygon" },
  { name: "Hutan Produksi Tetap", color: "#ffff66", kind: "polygon" },
  { name: "Hutan Produksi yang dapat di Konversi", color: "#fa8072", kind: "polygon" },
  { name: "Kawasan Konservasi", color: "#ee82ee", kind: "polygon" },
  { name: "Kawasan Konservasi Laut", color: "#9370db", kind: "polygon" },
  { name: "Tidak Terdefinisi", color: "#c0c0c0", kind: "polygon" },
  { name: "Tubuh Air", color: "#00b7ff", kind: "polygon" },
];

/** Two columns, matching the reference sheet: symbols left, hutan classes right. */
function legendBox(r: Rect): LayoutNode[] {
  const half = (r.w - 3) / 2;
  return [
    box("leg-box", r),
    text("leg-title", "Legenda", { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: 5 }, { size: 2.8, bold: true }),
    legend("leg-sym", { x: r.x + 1, y: r.y + 6, w: half, h: r.h - 8 }, SYMBOL_ENTRIES),
    text("leg-hutan-title", "Kawasan Hutan", { x: r.x + half + 2, y: r.y + 6, w: half, h: 4 }, {
      size: 2.3,
      bold: true,
    }),
    legend("leg-hutan", { x: r.x + half + 2, y: r.y + 10, w: half, h: r.h - 12 }, HUTAN_ENTRIES),
  ];
}

/** The generated verdicts — the payload of the whole sheet. */
function hasilBox(r: Rect, findings: string[]): LayoutNode[] {
  return [
    box("hasil-box", r),
    text("hasil-title", "Hasil Analisis", { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: 5 }, {
      size: 2.8,
      bold: true,
    }),
    ...numberedList("hasil", findings, { x: r.x + 2, y: r.y + 8, w: r.w - 4, h: r.h - 10 }, {
      size: 1.9,
      gap: 0.8,
    }),
  ];
}

const STYLE_FOR: Record<string, (typeof LAYER_STYLES)[string]> = {
  "kawasan-hutan": LAYER_STYLES.kawasanHutan,
  "persil-kkp": LAYER_STYLES.bidangTerdaftar,
  "hgu-kkp": LAYER_STYLES.hguTerdaftar,
  lsd: LAYER_STYLES.lp2bLsd,
  lp2b: LAYER_STYLES.lp2bLsd,
  "aset-pemda": LAYER_STYLES.asetPemda,
  "sungai-pantai": LAYER_STYLES.sungai,
};

register(petaTelaah);

export { petaTelaah };
