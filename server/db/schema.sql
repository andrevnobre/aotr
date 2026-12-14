-- aotr ingestion schema. Idempotent: safe to run again.
-- ts = shopper's clock (ordering within a session); received = server clock (calendar, retention).

create table if not exists sites (
  key        text primary key,
  name       text not null,
  origins    text[] not null,
  holdout    real not null default 0.1,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists views (
  pid      text primary key,
  site     text not null references sites(key),
  sid      text not null,
  grp      text not null check (grp in ('treatment', 'control')),
  path     text not null,
  prev     text,
  kind     text not null check (kind in ('load', 'route', 'back')),
  ts       timestamptz not null,
  received timestamptz not null default now()
);
create index if not exists views_site_received on views (site, received);
create index if not exists views_session on views (site, sid, ts);

create table if not exists links (
  pid      text primary key,
  site     text not null references sites(key),
  links    text[] not null,
  visible  text[] not null,
  chrome   text[] not null,
  total    integer not null,
  ts       timestamptz not null,
  received timestamptz not null default now()
);
create index if not exists links_site_received on links (site, received);

create table if not exists readies (
  pid      text primary key,
  site     text not null references sites(key),
  ms       integer not null,
  capped   boolean not null,
  ts       timestamptz not null,
  received timestamptz not null default now()
);
create index if not exists readies_site_received on readies (site, received);

create table if not exists clicks (
  pid      text not null,
  site     text not null references sites(key),
  to_path  text not null,
  idx      integer not null,
  chrome   boolean not null,
  visible  boolean not null,
  new_tab  boolean not null,
  ts       timestamptz not null,
  received timestamptz not null default now(),
  primary key (pid, to_path, ts)
);
create index if not exists clicks_site_received on clicks (site, received);
