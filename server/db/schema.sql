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

-- P1-3: prediction. Site settings, daily models, and what the browser predicted.
alter table sites add column if not exists canon     jsonb   not null default '[]';
alter table sites add column if not exists policy    text    not null default 'first-visible';
alter table sites add column if not exists enabled   boolean not null default false;
alter table sites add column if not exists budget    integer not null default 2;
alter table sites add column if not exists threshold real    not null default 0.1;
alter table sites add column if not exists beta1     real    not null default 10;
alter table sites add column if not exists beta2     real    not null default 10;

create table if not exists models (
  id    bigserial primary key,
  site  text not null references sites(key),
  built timestamptz not null default now(),
  body  jsonb not null,
  stats jsonb not null
);
create index if not exists models_site_built on models (site, built desc);

create table if not exists preds (
  pid      text primary key,
  site     text not null references sites(key),
  policy   text not null,
  top      text[] not null,
  probs    real[] not null,
  ts       timestamptz not null,
  received timestamptz not null default now()
);
create index if not exists preds_site_received on preds (site, received);

-- P1-4: what the actuator decided for each page view (acted on or not).
create table if not exists specs (
  pid      text primary key,
  site     text not null references sites(key),
  mode     text not null check (mode in ('handler', 'rules', 'none')),
  paths    text[] not null,
  acted    boolean not null,
  reason   text not null,
  ts       timestamptz not null,
  received timestamptz not null default now()
);
create index if not exists specs_site_received on specs (site, received);

-- Paths never speculated on (account, login, cart...): still recorded and predicted.
alter table sites add column if not exists skip text[] not null default '{}';

-- Script build that sent the view (null: built before it was sent). Tells old cached scripts from new ones.
alter table views add column if not exists sv text;
