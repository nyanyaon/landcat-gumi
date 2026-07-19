/**
 * Endpoint configuration (#299).
 *
 * `manifest.permissions.network` is a STATIC allowlist baked into the package —
 * the host refuses egress to anything not declared before the plugin ships. So
 * the hosts must be known at build time, and this module is the single place
 * they live: `manifest.ts` derives the allowlist from `NETWORK_HOSTS`, and the
 * adapters read the URLs.
 *
 * Changing an endpoint = edit here, rebuild, re-install (a new package is a new
 * consent). The concrete PostGIS URL lands with the service stand-up (#302).
 *
 * Both hosts MUST be publicly resolvable: the SSRF guard refuses `localhost`,
 * private/reserved IP ranges, `*.internal`/`*.local`, and same-app hosts.
 */

/**
 * Base URL of the PostGIS HTTP→GeoJSON front (#302), no trailing slash.
 * Contract: `GET <base>/<collection>/items?bbox=minx,miny,maxx,maxy` returns a
 * GeoJSON `FeatureCollection` (the OGC API — Features shape pg_featureserv
 * serves natively).
 */
export const POSTGIS_BASE = "https://REPLACE-ME.example.com/collections";

/**
 * External MVT reference tiles (#292: MVT is a third-party reference layer, not
 * our PostGIS). `{z}/{x}/{y}` are substituted per tile.
 */
export const MVT_TEMPLATE = "https://REPLACE-ME-tiles.example.com/{z}/{x}/{y}.pbf";

/** Extract the host from a URL/template without needing `URL` (absent in QuickJS). */
export function hostOf(url: string): string {
  const afterScheme = url.replace(/^[a-z]+:\/\//i, "");
  const end = afterScheme.search(/[/:?#]/);
  return end === -1 ? afterScheme : afterScheme.slice(0, end);
}

/**
 * The declared egress ceiling — every host any adapter may reach. Consumed by
 * `manifest.ts`; keep it exhaustive or the request is refused at the gate.
 */
export const NETWORK_HOSTS: string[] = [hostOf(POSTGIS_BASE), hostOf(MVT_TEMPLATE)];

/** Guard: the placeholders must be replaced before the adapters can be used. */
export function isConfigured(url: string): boolean {
  return !url.includes("REPLACE-ME");
}

/* --------------------------------------------------------------- schema */

/**
 * Collection ids published by the PostGIS front (#302).
 *
 * pg_featureserv exposes tables **schema-qualified** — `public.bidang_terdaftar`,
 * not `bidang_terdaftar`; the unqualified form 404s (verified against a live
 * pg_featureserv 1.3.1). Adjust the schema/table names to match the service,
 * then rebuild.
 */
export const COLLECTIONS = {
  bidangTerdaftar: "public.bidang_terdaftar",
  hguTerdaftar: "public.hgu_terdaftar",
  admin: "public.admin_desa",
  jalan: "public.jalan",
  sungai: "public.sungai",
  kawasanHutan: "public.kawasan_hutan",
  lp2b: "public.lp2b",
  lsd: "public.lsd",
  asetPemda: "public.aset_pemda",
  rtrw: "public.rtrw_pola_ruang",
  pippib: "public.pippib",
  garisPantai: "public.garis_pantai",
} as const;

/**
 * Candidate attribute names, tried in order — schemas vary between offices, so
 * each lookup accepts a few spellings rather than hard-failing on one.
 */
export const FIELDS = {
  nib: ["nib", "NIB", "no_nib"],
  desa: ["nama_desa", "desa", "kelurahan", "WADMKD"],
  kecamatan: ["nama_kecamatan", "kecamatan", "WADMKC"],
  kabupaten: ["nama_kabupaten", "kabupaten", "WADMKK"],
  provinsi: ["nama_provinsi", "provinsi", "WADMPR"],
  /** Class/label attribute used by telaah verdicts (#301). */
  kelas: ["kelas", "fungsi", "keterangan", "nama", "pola_ruang"],
} as const;
