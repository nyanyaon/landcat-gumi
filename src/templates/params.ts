/**
 * Per-template parameter declarations (#300, #301).
 *
 * These extend the common paper/scale/basemap params in `src/manifest.ts`. The
 * HOST renders them as a dialog — no plugin iframe is involved (#293) — and the
 * values arrive as the command's `args`.
 */
import type { PluginParamDecl } from "@gumi/plugin-sdk";

/**
 * Peta kerja's per-job berkas metadata (#295). Location fields are NOT here:
 * kecamatan / desa / kabupaten / provinsi are derived by admin-boundary lookup.
 */
export const PETA_KERJA_PARAMS: PluginParamDecl[] = [
  { id: "pemohon", label: "Nama Pemohon", type: "string", default: "" },
  { id: "suratTugas", label: "Nomor Surat Tugas", type: "string", default: "" },
  { id: "berkas", label: "Nomor Berkas", type: "string", default: "" },
  { id: "di302", label: "Nomor DI.302", type: "string", default: "" },
  { id: "petaPendaftaran", label: "No. Peta Pendaftaran", type: "string", default: "" },
  { id: "petugas", label: "Petugas Ukur", type: "string", default: "" },
  { id: "nip", label: "NIP", type: "string", default: "" },
  { id: "tahun", label: "Tahun", type: "string", default: "" },
];

export const TEMPLATE_PARAMS: Record<string, PluginParamDecl[]> = {
  "peta-kerja": PETA_KERJA_PARAMS,
};
