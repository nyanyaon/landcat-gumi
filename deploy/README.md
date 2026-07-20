# PostGIS HTTP→GeoJSON front (wayfinder #302)

landcat cannot reach a database: the plugin sandbox has no sockets, only an
allowlisted, cookieless HTTP proxy. So PostGIS sits behind **pg_featureserv**,
which serves OGC API — Features, i.e. exactly the contract
`src/adapters/postgis.ts` speaks:

```
GET <base>/<collection>/items?bbox=minx,miny,maxx,maxy&limit=<n>
→ GeoJSON FeatureCollection
```

## 1. Start it

```sh
docker compose -f deploy/docker-compose.yml up -d
curl 'http://localhost:9000/collections'
```

## 2. Load layers

From a shapefile (the image ships `shp2pgsql`), reprojecting to WGS84 — landcat
works in lng/lat:

```sh
docker compose -f deploy/docker-compose.yml exec -T postgis \
  sh -c 'shp2pgsql -s <SRID>:4326 -I -g geom /data/bidang.shp public.bidang_terdaftar' \
  | docker compose -f deploy/docker-compose.yml exec -T postgis psql -U landcat -d landcat
```

or, with GDAL to hand:

```sh
ogr2ogr -f PostgreSQL "PG:host=localhost port=55432 user=landcat password=landcat dbname=landcat" \
  bidang.shp -nln bidang_terdaftar -t_srs EPSG:4326 -lco GEOMETRY_NAME=geom -nlt PROMOTE_TO_MULTI
```

Table names must match `COLLECTIONS` in `src/config.ts`, and the attribute names
must be findable via `FIELDS` (each entry accepts several spellings).

## 3. Expose it publicly

The host's SSRF guard **refuses `localhost`, private and internal addresses**, so
a local-only endpoint can never work — the URL must resolve publicly.

```sh
cloudflared tunnel --url http://localhost:9000
```

> ⚠️ A quick tunnel is a **public, unauthenticated URL**. Anything loaded into
> this database is then reachable by anyone holding it. Do not point it at real
> cadastral data containing personal information unless you intend that
> exposure; prefer an extract, anonymised data, or a tunnel with access control.

## 4. Point landcat at it

Put the printed URL into `src/config.ts` (`POSTGIS_BASE = "<url>/collections"`),
then rebuild and repackage. `permissions.network` is **build-time**, so the
allowlist only picks up the new host on a rebuild — and a new package means a
fresh consent prompt on install.

## Verified locally (wayfinder #302)

This stack was brought up and exercised end to end before hand-off:

- `pg_featureserv` 1.3.1 serves the collection list and the `items` endpoint.
- A synthetic `bidang_terdaftar` (3 parcels near Lombok, one deliberately far
  outside the AOI) confirmed the exact request landcat's adapter issues:
  `GET /collections/public.bidang_terdaftar/items?bbox=…&limit=…` returns a
  GeoJSON `FeatureCollection`, in lng/lat, with attributes intact, and the
  out-of-AOI parcel **excluded by the bbox filter**.
- **Collections are schema-qualified.** `bidang_terdaftar` 404s;
  `public.bidang_terdaftar` works. `COLLECTIONS` in `src/config.ts` is prefixed
  accordingly.
- `featureserv` needs `restart: on-failure`: Postgres restarts once during
  first-time init, so it can pass its healthcheck a moment before it truly
  accepts connections.
