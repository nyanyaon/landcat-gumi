-- Synthetic layers for local/demo use (wayfinder #302).
--
-- NOT real cadastral data — deliberately, since this DB may be exposed through
-- a public tunnel. Positioned around a real AOI on Lombok (~116.10, -8.75) so
-- both templates exercise: some layers overlap the subject (hit verdicts),
-- others sit clear.
--
--   docker compose -f deploy/docker-compose.yml exec -T postgis \
--     psql -U landcat -d landcat < deploy/seed-synthetic.sql
--
-- Table names match COLLECTIONS in src/config.ts (schema-qualified as
-- public.*); attribute names are covered by that file's FIELDS candidate lists.
CREATE EXTENSION IF NOT EXISTS postgis;
DROP TABLE IF EXISTS public.bidang_terdaftar, public.hgu_terdaftar, public.admin_desa,
  public.jalan, public.sungai, public.kawasan_hutan, public.lp2b, public.lsd,
  public.aset_pemda, public.rtrw_pola_ruang, public.pippib, public.garis_pantai CASCADE;

CREATE TABLE public.admin_desa (id serial primary key, nama_desa text, nama_kecamatan text, nama_kabupaten text, nama_provinsi text, geom geometry(Polygon,4326));
INSERT INTO public.admin_desa(nama_desa,nama_kecamatan,nama_kabupaten,nama_provinsi,geom) VALUES
 ('Buwun Mas','Sekotong','Lombok Barat','Nusa Tenggara Barat', ST_MakeEnvelope(116.05,-8.80,116.15,-8.70,4326));

CREATE TABLE public.bidang_terdaftar (id serial primary key, nib text, geom geometry(Polygon,4326));
INSERT INTO public.bidang_terdaftar(nib,geom) VALUES
 ('01930', ST_MakeEnvelope(116.101,-8.751,116.105,-8.747,4326)),
 ('01940', ST_MakeEnvelope(116.106,-8.752,116.110,-8.748,4326)),
 ('00524', ST_MakeEnvelope(116.090,-8.760,116.094,-8.756,4326));

CREATE TABLE public.hgu_terdaftar (id serial primary key, nib text, geom geometry(Polygon,4326));
INSERT INTO public.hgu_terdaftar(nib,geom) VALUES ('HGU-1', ST_MakeEnvelope(116.20,-8.90,116.22,-8.88,4326));

CREATE TABLE public.kawasan_hutan (id serial primary key, kelas text, geom geometry(Polygon,4326));
INSERT INTO public.kawasan_hutan(kelas,geom) VALUES ('Hutan Lindung', ST_MakeEnvelope(116.103,-8.756,116.112,-8.744,4326));

CREATE TABLE public.rtrw_pola_ruang (id serial primary key, kelas text, geom geometry(Polygon,4326));
INSERT INTO public.rtrw_pola_ruang(kelas,geom) VALUES ('Kawasan Pariwisata', ST_MakeEnvelope(116.09,-8.77,116.13,-8.73,4326));

CREATE TABLE public.lp2b (id serial primary key, geom geometry(Polygon,4326));
CREATE TABLE public.lsd (id serial primary key, geom geometry(Polygon,4326));
INSERT INTO public.lsd(geom) VALUES (ST_MakeEnvelope(116.108,-8.755,116.115,-8.749,4326));
CREATE TABLE public.aset_pemda (id serial primary key, geom geometry(Polygon,4326));
CREATE TABLE public.pippib (id serial primary key, geom geometry(Polygon,4326));

CREATE TABLE public.jalan (id serial primary key, geom geometry(LineString,4326));
INSERT INTO public.jalan(geom) VALUES (ST_MakeLine(ST_Point(116.10,-8.76),ST_Point(116.11,-8.74)));
CREATE TABLE public.sungai (id serial primary key, geom geometry(LineString,4326));
INSERT INTO public.sungai(geom) VALUES (ST_MakeLine(ST_Point(116.095,-8.75),ST_Point(116.098,-8.74)));
CREATE TABLE public.garis_pantai (id serial primary key, geom geometry(LineString,4326));
INSERT INTO public.garis_pantai(geom) VALUES (ST_MakeLine(ST_Point(116.05,-8.79),ST_Point(116.15,-8.79)));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['bidang_terdaftar','hgu_terdaftar','admin_desa','jalan','sungai','kawasan_hutan','lp2b','lsd','aset_pemda','rtrw_pola_ruang','pippib','garis_pantai']
  LOOP EXECUTE format('CREATE INDEX ON public.%I USING GIST (geom)', t); END LOOP;
END $$;
