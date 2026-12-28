/** The two calls the store needs: expo-sqlite on the phone, node:sqlite in tests. One statement per call. */
export type Param = string | number | null;

export interface Db {
  run(sql: string, params?: Param[]): Promise<unknown>;
  all<T>(sql: string, params?: Param[]): Promise<T[]>;
}

export const schema = [
  `create table if not exists sites (id integer primary key, name text not null, address text not null)`,
  `create table if not exists inspections (
     id text primary key, site_id integer not null, title text not null, status text not null default 'open',
     deleted integer not null default 0, updated_by text)`,
  `create table if not exists findings (
     id text primary key, inspection_id text not null, title text not null, note text not null default '',
     result text not null default 'unchecked', severity text, fix text not null default '',
     deleted integer not null default 0, updated_by text)`,
  `create table if not exists photos (
     id text primary key, finding_id text not null, uri text, state text not null default 'waiting')`,
  // One row per record that still has something to send. `request` is what went to the server and has not
  // been answered: it may or may not have been saved there.
  `create table if not exists outbox (
     record_id text primary key, kind text not null, base text, changed text not null, rev integer not null,
     request text, rejected text)`,
  `create table if not exists conflicts (
     record_id text not null, kind text not null, field text not null, mine text not null, theirs text not null,
     changed_by text not null, dropped text, primary key (record_id, field))`,
  `create table if not exists meta (key text primary key, value text not null)`,
];
