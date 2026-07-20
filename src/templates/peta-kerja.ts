/**
 * PETA KERJA — the surveyor's field map (#295).
 *
 * The *Petugas Ukur* carries this to locate and measure the requested parcel
 * against its registered neighbours. It prints **no computed analysis**: the
 * spatial work is AOI-bounded neighbour *selection*, and all verdicts belong to
 * peta telaah spasial (#296 / #301).
 *
 * Sheet: A4 landscape by default — map frame left, info column right holding
 * title + north + text scale, LOKASI, LEGENDA (+ code key), the berkas metadata
 * table, and the signature block; Provinsi / Kabupaten header above the frame.
 */
import type { FeatureCollection, LayoutNode, LayoutSheet } from "@gumi/plugin-sdk";
import { register } from "../framework/registry";
import type { LandcatTemplate, TemplateIo } from "../framework/types";
import {
  box,
  hline,
  keyValueTable,
  legend,
  mapFrame,
  northArrow,
  pageLayout,
  groupThousands,
  sheet,
  stack,
  text,
  type LegendEntry,
  type Rect,
} from "../framework/sheet";
import { centroidOf, featureContaining, readField } from "../framework/geo";
import { addStyledLayer, LAYER_STYLES } from "../adapters";
import { COLLECTIONS, FIELDS } from "../config";

export interface Lokasi {
  desa: string;
  kecamatan: string;
  kabupaten: string;
  provinsi: string;
}

export interface PetaKerjaAnalysis {
  subject: FeatureCollection;
  bidangTerdaftar: FeatureCollection;
  lokasi: Lokasi;
  /** Layers that could not be fetched — surfaced on the sheet rather than hidden. */
  missing: string[];
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Fetch a collection, tolerating absence: a missing reference layer must not kill the map. */
async function tryFetch(
  io: TemplateIo,
  collection: string,
  missing: string[],
): Promise<FeatureCollection> {
  if (!io.load.postgis) {
    missing.push(collection);
    return EMPTY;
  }
  try {
    return await io.load.postgis(collection, io.aoi);
  } catch {
    missing.push(collection);
    return EMPTY;
  }
}

const petaKerja: LandcatTemplate<PetaKerjaAnalysis> = {
  id: "peta-kerja",
  title: "Peta Kerja",
  inputs: { subject: "selection", overlays: ["postgis", "mvt"] },

  async analyze(io) {
    const missing: string[] = [];
    const subject = io.subject;

    // Registered neighbours + the reference furniture, all AOI-bounded.
    const bidangTerdaftar = await tryFetch(io, COLLECTIONS.bidangTerdaftar, missing);
    const jalan = await tryFetch(io, COLLECTIONS.jalan, missing);
    const sungai = await tryFetch(io, COLLECTIONS.sungai, missing);
    const admin = await tryFetch(io, COLLECTIONS.admin, missing);

    // Location is DERIVED, not typed: find the admin polygon containing the
    // subject. `intersect` would drop the very properties we need, so this is a
    // local point-in-polygon test.
    const centre = centroidOf(subject);
    const adminFeature = centre ? featureContaining(admin, centre) : null;
    const props = adminFeature?.properties ?? null;
    const lokasi: Lokasi = {
      desa: readField(props, [...FIELDS.desa]),
      kecamatan: readField(props, [...FIELDS.kecamatan]),
      kabupaten: readField(props, [...FIELDS.kabupaten]),
      provinsi: readField(props, [...FIELDS.provinsi]),
    };

    // Push what the map frame must render, bottom-up. NIB labels are layer
    // styling — layout text nodes live in paper space and can't follow geometry.
    //
    // NOTE: `project.gesture(label, fn)` is NOT usable from a plugin — the
    // membrane marshals data only, so the callback is dropped and the host
    // receives `undefined` (verified). Writes are issued sequentially and
    // coalesced with a single `history.commit()` instead.
    if (jalan.features.length) {
      await addStyledLayer(io.host, jalan, { name: "Jalan", style: LAYER_STYLES.jalan });
    }
    if (sungai.features.length) {
      await addStyledLayer(io.host, sungai, { name: "Saluran/Sungai", style: LAYER_STYLES.sungai });
    }
    if (bidangTerdaftar.features.length) {
      await addStyledLayer(io.host, bidangTerdaftar, {
        name: "Bidang Terdaftar",
        style: LAYER_STYLES.bidangTerdaftar,
        labelField: FIELDS.nib[0],
        labelColor: "#ff00ff",
      });
    }
    await addStyledLayer(io.host, subject, {
      name: "Bidang Dimohonkan",
      style: LAYER_STYLES.bidangDimohon,
      labelField: FIELDS.nib[0],
      labelColor: "#b8a000",
    });
    await io.host.history.commit("Peta Kerja: siapkan layer");

    return { subject, bidangTerdaftar, lokasi, missing };
  },

  buildSheet(analysis, io) {
    const p = io.paper;
    const l = pageLayout(p, { margin: 8, columnFrac: 0.27 });
    const params = io.params as Record<string, string>;
    const { lokasi } = analysis;
    const children: LayoutNode[] = [];

    // Header strip above the frame.
    children.push(
      text("hdr-prov", `Provinsi ${lokasi.provinsi}`, { x: l.inner.x, y: 2.5, w: l.map.w / 2, h: 5 }, { size: 2.6 }),
      text(
        "hdr-kab",
        `Kabupaten ${lokasi.kabupaten}`,
        { x: l.inner.x + l.map.w / 2, y: 2.5, w: l.map.w / 2, h: 5 },
        { size: 2.6, align: "center" },
      ),
    );

    // Map frame.
    children.push(box("map-box", l.map));
    children.push(
      mapFrame("mf", l.map, {
        sourceFileId: io.projectId,
        center: [(io.aoi[0] + io.aoi[2]) / 2, (io.aoi[1] + io.aoi[3]) / 2],
        scale: io.params.scale,
        grid: false,
      }),
    );

    // Info column: five stacked boxes.
    const [head, lok, leg, meta, sign] = stack(
      l.column.x,
      l.column.y,
      l.column.w,
      [46, 22, 60, 26, l.column.h - 46 - 22 - 60 - 26],
    ) as [Rect, Rect, Rect, Rect, Rect];

    children.push(...headBox(head, io.params.scale));
    children.push(...lokasiBox(lok, lokasi, params.petaPendaftaran ?? ""));
    children.push(...legendBox(leg));
    children.push(...metaBox(meta, params));
    children.push(...signatureBox(sign, lokasi, params));

    if (analysis.missing.length > 0) {
      children.push(
        text(
          "warn",
          `Layer tidak tersedia: ${analysis.missing.join(", ")}`,
          { x: l.map.x + 2, y: l.map.y + l.map.h - 5, w: l.map.w - 4, h: 4 },
          { size: 2, color: "#b00000" },
        ),
      );
    }

    return sheet({ id: "peta-kerja", paper: p, children });
  },
};

/* --------------------------------------------------------- column boxes */

function headBox(r: Rect, scale: number): LayoutNode[] {
  return [
    box("head-box", r),
    text("title", "PETA KERJA", { x: r.x, y: r.y + 3, w: r.w, h: 6 }, { size: 4, align: "center", bold: true }),
    text("north-u", "U", { x: r.x, y: r.y + 12, w: r.w, h: 4 }, { size: 3, align: "center" }),
    northArrow("na", { x: r.x + r.w / 2 - 5, y: r.y + 16, w: 10, h: 16 }, "mf"),
    // Peta kerja states the scale as TEXT — the sample carries no scale bar.
    text(
      "scale",
      `Skala 1 : ${groupThousands(scale)}`,
      { x: r.x, y: r.y + 35, w: r.w, h: 6 },
      { size: 3.2, align: "center" },
    ),
  ];
}

function lokasiBox(r: Rect, lokasi: Lokasi, petaPendaftaran: string): LayoutNode[] {
  return [
    text("lok-title", "L O K A S I", { x: r.x, y: r.y + 1, w: r.w, h: 5 }, { size: 2.8, align: "center" }),
    ...keyValueTable(
      "lok",
      [
        ["Kecamatan", `: ${lokasi.kecamatan}`],
        ["Kelurahan/Desa", `: ${lokasi.desa}`],
        ["No. Peta Pendaftaran", `: ${petaPendaftaran}`],
      ],
      { x: r.x, y: r.y + 6, w: r.w, h: r.h - 6 },
      { rowH: 4.5, size: 2.1, labelFrac: 0.55, border: false },
    ),
    box("lok-box", r),
  ];
}

const LEGEND_ENTRIES: LegendEntry[] = [
  { name: "Jalan", color: "#ff0000", kind: "line" },
  { name: "Saluran/Sungai", color: "#0000ff", kind: "line" },
  { name: "Batas Bidang terdaftar", color: "#ff00ff", kind: "polygon" },
  { name: "Deliniasi Perkiraan Bidang yang dimohonkan", color: "#ffff00", kind: "polygon" },
  { name: "Batas Kawasan Hutan", color: "#00a000", kind: "line" },
  { name: "Garis Pantai Berdasarkan BIG", color: "#00008b", kind: "line" },
];

/** The code key beneath the symbols — NIB / Nomor Hak / Surat Ukur / NIBEL. */
const CODE_KEY: Array<[string, string]> = [
  ["00001", "= NIB"],
  ["M.00001", "= Nomor Hak"],
  ["SU.00001/1999", "= Nomor Surat Ukur"],
  ["23010000000000", "= NIBEL"],
];

function legendBox(r: Rect): LayoutNode[] {
  const keyTop = r.y + 34;
  return [
    text("leg-title", "L E G E N D A", { x: r.x, y: r.y + 1, w: r.w, h: 5 }, { size: 2.8, align: "center" }),
    legend("leg", { x: r.x + 1, y: r.y + 6, w: r.w - 2, h: 27 }, LEGEND_ENTRIES),
    hline("leg-rule", { x: r.x + 2, y: keyTop - 1, w: r.w - 4 }),
    ...keyValueTable("code", CODE_KEY, { x: r.x + 1, y: keyTop, w: r.w - 2, h: r.h - 34 }, {
      rowH: 4.5,
      size: 2.1,
      labelFrac: 0.5,
      border: false,
    }),
    box("leg-box", r),
  ];
}

function metaBox(r: Rect, params: Record<string, string>): LayoutNode[] {
  return keyValueTable(
    "meta",
    [
      ["Nama Pemohon", params.pemohon ?? ""],
      ["Nomor Surat Tugas", params.suratTugas ?? ""],
      ["Nomor Berkas", params.berkas ?? ""],
      ["Nomor DI.302", params.di302 ?? ""],
    ],
    r,
    { rowH: r.h / 4, size: 2.1, labelFrac: 0.45, rules: true },
  );
}

function signatureBox(r: Rect, lokasi: Lokasi, params: Record<string, string>): LayoutNode[] {
  const tahun = params.tahun ?? "";
  return [
    text(
      "sig-place",
      `${lokasi.kabupaten}, ${tahun}`,
      { x: r.x, y: r.y + 3, w: r.w, h: 5 },
      { size: 2.6, align: "center" },
    ),
    text("sig-role", "Petugas Ukur", { x: r.x, y: r.y + 9, w: r.w, h: 5 }, { size: 2.6, align: "center" }),
    text(
      "sig-name",
      params.petugas ?? "",
      { x: r.x, y: r.y + r.h - 12, w: r.w, h: 5 },
      { size: 2.6, align: "center" },
    ),
    hline("sig-rule", { x: r.x + 6, y: r.y + r.h - 6.5, w: r.w - 12 }),
    text(
      "sig-nip",
      params.nip ? `NIP. ${params.nip}` : "",
      { x: r.x, y: r.y + r.h - 6, w: r.w, h: 5 },
      { size: 2.4, align: "center" },
    ),
  ];
}

register(petaKerja);

export { petaKerja };
