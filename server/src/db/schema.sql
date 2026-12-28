create extension if not exists vector;
-- Every write takes the next number; a phone asks for everything after the last number it saw.
create sequence if not exists change_seq;

-- Sites belong to an organisation, and everything else hangs off a site.
create table if not exists organisations (
  id serial primary key,
  name text not null
);

create table if not exists users (
  id serial primary key,
  org_id int not null references organisations (id),
  name text not null,
  email text not null unique,
  password text not null
);

create table if not exists sites (
  id serial primary key,
  org_id int not null references organisations (id),
  name text not null,
  address text not null
);

create table if not exists inspections (
  id uuid primary key,
  site_id int not null references sites (id),
  title text not null,
  status text not null default 'open' check (status in ('open', 'submitted')),
  deleted boolean not null default false,
  updated_by int not null references users (id),
  updated_at timestamptz not null default now(),
  seq bigint not null default nextval('change_seq')
);

create table if not exists findings (
  id uuid primary key,
  inspection_id uuid not null references inspections (id),
  title text not null,
  note text not null default '',
  result text not null default 'unchecked' check (result in ('unchecked', 'ok', 'defect')),
  severity text check (severity in ('low', 'medium', 'high')),
  fix text not null default '',
  deleted boolean not null default false,
  updated_by int not null references users (id),
  updated_at timestamptz not null default now(),
  seq bigint not null default nextval('change_seq'),
  -- all-MiniLM-L6-v2 of the title and note, for "what did we do last time?"
  embedding vector(384)
);

create table if not exists photos (
  id uuid primary key,
  finding_id uuid not null references findings (id),
  mime text not null,
  bytes bytea not null,
  seq bigint not null default nextval('change_seq')
);

create index if not exists inspections_seq on inspections (seq);
create index if not exists findings_seq on findings (seq);
create index if not exists photos_seq on photos (seq);
