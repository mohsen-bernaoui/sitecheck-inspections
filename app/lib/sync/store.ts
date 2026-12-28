import { type Db, type Param, schema } from './db.ts';
import type {
  Change, Conflict, Fields, Finding, Inspection, Kind, Photo, Problem, Site, SyncResponse, Value,
} from './model.ts';

/** How many records go in one request. The server's body limit allows this many at their largest. */
export const BATCH = 25;

const records = {
  inspection: {
    table: 'inspections',
    parent: 'site_id',
    defaults: { title: '', status: 'open', deleted: false } as Fields,
  },
  finding: {
    table: 'findings',
    parent: 'inspection_id',
    defaults: { title: '', note: '', result: 'unchecked', severity: null, fix: '', deleted: false } as Fields,
  },
};

interface Pending {
  kind: Kind;
  base: Fields | null;
  changed: Fields;
  rev: number;
  /** Sent and not answered yet, so the server may already have it. */
  unanswered?: boolean;
}

/** One change exactly as it went out, kept until the server answers. */
interface Request {
  base: Fields | null;
  values: Fields;
  rev: number;
}

export interface Batch {
  cursor: number;
  changes: Change[];
  revs: Map<string, number>;
}

/**
 * The phone's copy of the data and the queue of edits still to send. Every edit is written here first and
 * works with no network; `take` and `settle` are the two halves of one upload.
 */
export class Store {
  private readonly db: Db;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(db: Db) {
    this.db = db;
  }

  async init(): Promise<void> {
    for (const statement of schema) await this.db.run(statement);
  }

  /** Calls back after anything changes, so screens can reload. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** One writer at a time, all or nothing. */
  private atomic<T>(work: () => Promise<T>): Promise<T> {
    const done = this.queue.then(async () => {
      await this.db.run('begin');
      try {
        const result = await work();
        await this.db.run('commit');
        return result;
      } catch (error) {
        await this.db.run('rollback');
        throw error;
      }
    });
    this.queue = done.then(
      () => this.listeners.forEach((listener) => listener()),
      () => {},
    );
    return done;
  }

  // ---- reading ----

  sites(): Promise<Site[]> {
    return this.db.all<Site>('select id, name, address from sites order by name');
  }

  async inspections(): Promise<Inspection[]> {
    return (await this.db.all('select * from inspections where deleted = 0 order by title')).map(toRecord<Inspection>);
  }

  async inspection(id: string): Promise<Inspection | null> {
    return this.row('inspection', id) as Promise<Inspection | null>;
  }

  async findings(inspectionId: string): Promise<Finding[]> {
    const rows = await this.db.all('select * from findings where inspection_id = ? and deleted = 0 order by rowid', [
      inspectionId,
    ]);
    return rows.map(toRecord<Finding>);
  }

  async finding(id: string): Promise<Finding | null> {
    return this.row('finding', id) as Promise<Finding | null>;
  }

  photos(findingId: string): Promise<Photo[]> {
    return this.db.all<Photo>('select id, finding_id, uri, state from photos where finding_id = ? order by rowid', [
      findingId,
    ]);
  }

  async conflicts(): Promise<Conflict[]> {
    const rows = await this.db.all<Record<string, string>>('select * from conflicts order by rowid');
    return rows.map((row) => ({
      record_id: row.record_id,
      kind: row.kind as Kind,
      field: row.field,
      mine: JSON.parse(row.mine) as Value,
      theirs: JSON.parse(row.theirs) as Value,
      by: row.changed_by,
    }));
  }

  problems(): Promise<Problem[]> {
    return this.db.all<Problem>('select record_id, kind, rejected as reason from outbox where rejected is not null');
  }

  /** Records and photos that have not reached the server yet. */
  async waiting(): Promise<number> {
    const [row] = await this.db.all<{ n: number }>(
      `select (select count(*) from outbox where rejected is null)
            + (select count(*) from photos where state = 'waiting') as n`,
    );
    return row.n;
  }

  // ---- editing ----

  /** Creates the record if it is new, otherwise changes the given fields. */
  edit(kind: Kind, id: string, values: Fields): Promise<void> {
    return this.atomic(() => this.write(kind, id, values));
  }

  addPhoto(id: string, findingId: string, uri: string): Promise<void> {
    return this.atomic(async () => {
      await this.db.run('insert into photos (id, finding_id, uri) values (?, ?, ?)', [id, findingId, uri]);
    });
  }

  /** `mine` sends the person's value again, on top of what is there now. */
  resolve(recordId: string, field: string, keep: 'mine' | 'theirs'): Promise<void> {
    return this.atomic(async () => {
      const [conflict] = await this.db.all<Record<string, string>>(
        'select * from conflicts where record_id = ? and field = ?',
        [recordId, field],
      );
      if (!conflict) return;
      await this.db.run('delete from conflicts where record_id = ? and field = ?', [recordId, field]);
      if (keep === 'theirs') return;
      const mine = JSON.parse(conflict.mine) as Value;
      // Someone deleted the record while this phone was editing it: keeping mine brings it back with the edits.
      const dropped = conflict.dropped ? (JSON.parse(conflict.dropped) as Fields) : {};
      await this.write(conflict.kind as Kind, recordId, { ...dropped, [field]: mine });
    });
  }

  private async write(kind: Kind, id: string, values: Fields): Promise<void> {
    const { parent, defaults } = records[kind];
    const current = await this.row(kind, id);
    const pending = await this.pending(id);

    if (!current) {
      const full = { ...defaults, ...values };
      await this.put(kind, id, full);
      await this.save(id, { kind, base: null, changed: full, rev: 1 });
      return;
    }

    const changed = Object.entries(values).filter(([field, value]) => field !== parent && current[field] !== value);
    if (changed.length === 0) return;
    // Findings refused because their inspection was refused get another chance once it is corrected.
    if (kind === 'inspection') {
      await this.db.run(
        'update outbox set rejected = null where record_id in (select id from findings where inspection_id = ?)',
        [id],
      );
    }
    const deleting = values.deleted === true;
    // Never sent: the server has nothing to hear about.
    if (deleting && pending && pending.base === null && !pending.unanswered) return this.forget(kind, id);

    let base: Fields | null = null;
    if (!pending || pending.base !== null) {
      base = { ...pending?.base };
      // Deleting removes the whole record, so the server is told everything that was seen.
      const seen = deleting ? Object.keys(defaults) : changed.map(([field]) => field);
      for (const field of seen) if (!(field in base)) base[field] = current[field] as Value;
    }
    await this.put(kind, id, { ...current, ...Object.fromEntries(changed) });
    await this.save(id, {
      kind,
      base,
      changed: { ...pending?.changed, ...Object.fromEntries(changed) },
      rev: (pending?.rev ?? 0) + 1,
    });
  }

  // ---- uploading ----

  /**
   * The next records to send, parents before their findings. A change whose answer was lost goes again exactly
   * as it was, so the server recognises it; later edits follow once it is answered.
   */
  take(): Promise<Batch> {
    return this.atomic(async () => {
      const rows = await this.db.all<Record<string, string> & { rev: number }>(
        `select record_id, kind, base, changed, rev, request from outbox where rejected is null
          order by case kind when 'inspection' then 0 else 1 end, rowid limit ${BATCH}`,
      );
      const [cursor] = await this.db.all<{ value: string }>("select value from meta where key = 'cursor'");
      const changes: Change[] = [];
      const revs = new Map<string, number>();
      for (const row of rows) {
        const request: Request = row.request
          ? (JSON.parse(row.request) as Request)
          : {
              base: row.base === null ? null : (JSON.parse(row.base) as Fields),
              values: JSON.parse(row.changed) as Fields,
              rev: row.rev,
            };
        await this.db.run('update outbox set request = ? where record_id = ?', [JSON.stringify(request), row.record_id]);
        changes.push({ kind: row.kind as Kind, id: row.record_id, base: request.base, values: request.values });
        revs.set(row.record_id, request.rev);
      }
      return { cursor: Number(cursor?.value ?? 0), revs, changes };
    });
  }

  /** Applies the server's answer. Edits made while the request was on its way stay queued. */
  settle(batch: Batch, response: SyncResponse): Promise<void> {
    return this.atomic(async () => {
      for (const result of response.results) {
        const sent = batch.changes.find((change) => change.id === result.id);
        const pending = await this.pending(result.id);
        if (!sent || !pending) continue;
        await this.db.run('update outbox set request = null where record_id = ?', [result.id]);
        if (result.status === 'rejected') {
          if (pending.rev === batch.revs.get(result.id)) {
            await this.db.run('update outbox set rejected = ? where record_id = ?', [result.reason, result.id]);
          }
          continue;
        }
        let rest = { ...pending.changed };
        for (const conflict of result.status === 'conflict' ? result.conflicts : []) {
          const { field, theirs, by } = conflict;
          const mine = field in rest ? rest[field] : conflict.mine;
          const deletedByThem = field === 'deleted' && theirs === true;
          await this.db.run(
            `insert or replace into conflicts (record_id, kind, field, mine, theirs, changed_by, dropped)
             values (?, ?, ?, ?, ?, ?, ?)`,
            [result.id, sent.kind, field, JSON.stringify(mine), JSON.stringify(theirs), by,
              deletedByThem ? JSON.stringify(rest) : null],
          );
          const current = await this.row(sent.kind, result.id);
          if (current) await this.put(sent.kind, result.id, { ...current, [field]: theirs });
          delete rest[field];
          if (deletedByThem) rest = {};
        }
        await this.keepUnsent(result.id, sent, pending, rest);
      }
      await this.pull(response);
    });
  }

  /** What was edited again after sending is queued on top of what the server now holds. */
  private async keepUnsent(id: string, sent: Change, pending: Pending, rest: Fields): Promise<void> {
    const changed = Object.entries(rest).filter(([field, value]) => !(field in sent.values) || sent.values[field] !== value);
    if (changed.length === 0) {
      await this.db.run('delete from outbox where record_id = ?', [id]);
      return;
    }
    const known = { ...pending.base, ...sent.values };
    const fields = 'deleted' in rest ? Object.keys(known) : changed.map(([field]) => field);
    const base = Object.fromEntries(
      fields.filter((field) => field !== records[sent.kind].parent).map((field) => [field, known[field] ?? null]),
    );
    await this.save(id, { kind: sent.kind, base, changed: Object.fromEntries(changed), rev: pending.rev });
  }

  private async pull(response: SyncResponse): Promise<void> {
    await this.db.run('delete from sites');
    for (const site of response.sites) {
      await this.db.run('insert into sites (id, name, address) values (?, ?, ?)', [site.id, site.name, site.address]);
    }
    const rows: [Kind, Inspection[] | Finding[]][] = [
      ['inspection', response.inspections],
      ['finding', response.findings],
    ];
    for (const [kind, list] of rows) {
      for (const row of list) {
        // Edits still waiting to be sent stay on screen.
        const pending = await this.pending(row.id);
        await this.put(kind, row.id, { ...(row as unknown as Fields), ...pending?.changed });
      }
    }
    for (const photo of response.photos) {
      await this.db.run("insert or ignore into photos (id, finding_id, state) values (?, ?, 'sent')", [
        photo.id,
        photo.finding_id,
      ]);
    }
    await this.db.run("insert or replace into meta (key, value) values ('cursor', ?)", [String(response.cursor)]);
  }

  /** Photos whose finding the server already knows. */
  photosToSend(): Promise<(Photo & { uri: string })[]> {
    return this.db.all(
      `select id, finding_id, uri, state from photos p where state = 'waiting'
          and not exists (select 1 from outbox o where o.record_id = p.finding_id and o.base is null)
        order by rowid`,
    );
  }

  photoDone(id: string, state: 'sent' | 'refused'): Promise<void> {
    return this.atomic(async () => {
      await this.db.run('update photos set state = ? where id = ?', [state, id]);
    });
  }

  // ---- rows ----

  private async row(kind: Kind, id: string): Promise<Record<string, unknown> | null> {
    const [row] = await this.db.all(`select * from ${records[kind].table} where id = ?`, [id]);
    return row ? toRecord<Record<string, unknown>>(row) : null;
  }

  /** Column names come from `records`, never from the server. */
  private async put(kind: Kind, id: string, values: Record<string, unknown>): Promise<void> {
    const { table, parent, defaults } = records[kind];
    const columns = [parent, ...Object.keys(defaults), 'updated_by'];
    const params = columns.map((column) => {
      const value = values[column] ?? defaults[column] ?? null;
      return (typeof value === 'boolean' ? Number(value) : value) as Param;
    });
    await this.db.run(
      `insert into ${table} (id, ${columns.join(', ')}) values (?, ${columns.map(() => '?').join(', ')})
       on conflict (id) do update set ${columns.map((column) => `${column} = excluded.${column}`).join(', ')}`,
      [id, ...params],
    );
  }

  private async pending(id: string): Promise<Pending | null> {
    const [row] = await this.db.all<{ kind: Kind; base: string | null; changed: string; rev: number; request: string | null }>(
      'select kind, base, changed, rev, request from outbox where record_id = ?',
      [id],
    );
    if (!row) return null;
    return {
      kind: row.kind,
      base: row.base === null ? null : (JSON.parse(row.base) as Fields),
      changed: JSON.parse(row.changed) as Fields,
      rev: row.rev,
      unanswered: row.request !== null,
    };
  }

  /** A new edit clears an earlier refusal. The row keeps its place in the queue. */
  private async save(id: string, pending: Pending): Promise<void> {
    await this.db.run(
      `insert into outbox (record_id, kind, base, changed, rev) values (?, ?, ?, ?, ?)
       on conflict (record_id) do update set base = excluded.base, changed = excluded.changed,
         rev = excluded.rev, rejected = null`,
      [id, pending.kind, pending.base && JSON.stringify(pending.base), JSON.stringify(pending.changed), pending.rev],
    );
  }

  private async forget(kind: Kind, id: string): Promise<void> {
    if (kind === 'inspection') {
      for (const { id: finding } of await this.db.all<{ id: string }>('select id from findings where inspection_id = ?', [id])) {
        await this.forget('finding', finding);
      }
    } else {
      await this.db.run('delete from photos where finding_id = ?', [id]);
    }
    await this.db.run(`delete from ${records[kind].table} where id = ?`, [id]);
    await this.db.run('delete from outbox where record_id = ?', [id]);
  }
}

function toRecord<T>(row: unknown): T {
  const record = { ...(row as Record<string, unknown>) };
  record.deleted = Boolean(record.deleted);
  return record as T;
}
