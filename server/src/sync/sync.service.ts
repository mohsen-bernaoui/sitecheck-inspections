import { Inject, Injectable } from '@nestjs/common';
import { Client, Database } from '../db/database.js';
import { embed } from '../suggest/embedder.js';
import { Kind, editableOf, kinds, problem } from './fields.js';
import { Conflict, Fields, Value, merge } from './merge.js';

export interface Change {
  kind: Kind;
  id: string;
  /** The values the phone saw before this change; null for a record it just created. */
  base: Fields | null;
  values: Fields;
}

export type Result =
  | { id: string; status: 'applied' }
  | { id: string; status: 'conflict'; conflicts: (Conflict & { by: string })[] }
  | { id: string; status: 'rejected'; reason: string };

@Injectable()
export class SyncService {
  constructor(@Inject(Database) private readonly db: Database) {}

  /** Applies a phone's changes, then returns everything that changed since its last visit. */
  sync(userId: number, orgId: number, cursor: number, changes: Change[]) {
    return this.db.write(async (client) => {
      // A refused record never blocks the rest of the queue: apply() answers for each one.
      const results: Result[] = [];
      for (const change of changes) results.push(await this.apply(client, userId, orgId, change));
      return { results, ...(await this.pull(client, orgId, cursor)) };
    });
  }

  private async apply(client: Client, userId: number, orgId: number, change: Change): Promise<Result> {
    const { kind, id, base, values } = change ?? ({} as Change);
    let reason = problem(kind, id, values, false, base);
    if (reason) return { id, status: 'rejected', reason };
    const { table, from, parent, fixed } = kinds[kind];
    const current = (
      await client.query(
        `select r.*, s.org_id, u.name as updated_by_name from ${from} join users u on u.id = r.updated_by where r.id = $1`,
        [id],
      )
    ).rows[0];
    // Another organisation's record gets the same answer as a missing parent: nothing about it is revealed.
    const unknown: Result = { id, status: 'rejected', reason: 'the record it belongs to does not exist' };
    if (current && current.org_id !== orgId) return unknown;
    reason = problem(kind, id, values, !current);
    if (reason) return { id, status: 'rejected', reason };
    if (!current && (await client.query(parent.sql, [values[parent.field], orgId])).rowCount === 0) return unknown;

    // Which parent a record belongs to is set once.
    const editable = Object.fromEntries(Object.entries(values).filter(([field]) => !Object.hasOwn(fixed, field)));
    const merged = merge(current ? editableOf(kind, current) : null, base ?? null, editable);
    const apply: Record<string, Value> = current ? merged.apply : { ...values };

    if (Object.keys(apply).length > 0) {
      const embedding = kind === 'finding' ? await this.embedding(current, apply) : undefined;
      if (embedding) apply.embedding = embedding;
      // Column names come from the allow-list in fields.ts, never from the request.
      const columns = Object.keys(apply);
      const params = columns.map((column) => apply[column]);
      if (current) {
        const sets = columns.map((column, i) => `${column} = $${i + 3}`).join(', ');
        await client.query(
          `update ${table} set ${sets}, updated_by = $2, updated_at = now(), seq = nextval('change_seq') where id = $1`,
          [id, userId, ...params],
        );
      } else {
        const marks = columns.map((_, i) => `$${i + 3}`).join(', ');
        await client.query(
          `insert into ${table} (id, updated_by, ${columns.join(', ')}) values ($1, $2, ${marks})`,
          [id, userId, ...params],
        );
      }
    }
    if (merged.conflicts.length === 0) return { id, status: 'applied' };
    return {
      id,
      status: 'conflict',
      conflicts: merged.conflicts.map((conflict) => ({ ...conflict, by: current.updated_by_name })),
    };
  }

  /** Recomputed only when the words change. */
  private async embedding(current: Record<string, unknown> | undefined, apply: Record<string, Value>) {
    if (current && !('title' in apply) && !('note' in apply)) return undefined;
    const title = (apply.title ?? current?.title ?? '') as string;
    const note = (apply.note ?? current?.note ?? '') as string;
    return JSON.stringify(await embed(`${title}. ${note}`));
  }

  private async pull(client: Client, orgId: number, cursor: number) {
    const rows = async (sql: string) => (await client.query(sql, [orgId, cursor])).rows;
    const changed = (kind: Kind, columns: string) =>
      rows(
        `select ${columns}, r.seq::int as seq, u.name as updated_by
           from ${kinds[kind].from} join users u on u.id = r.updated_by
          where s.org_id = $1 and r.seq > $2 order by r.seq`,
      );
    const inspections = await changed('inspection', 'r.id, r.site_id, r.title, r.status, r.deleted');
    const findings = await changed(
      'finding',
      'r.id, r.inspection_id, r.title, r.note, r.result, r.severity, r.fix, r.deleted',
    );
    const photos = await rows(
      `select p.id, p.finding_id, p.seq::int as seq
         from photos p join findings f on f.id = p.finding_id
         join inspections i on i.id = f.inspection_id join sites s on s.id = i.site_id
        where s.org_id = $1 and p.seq > $2 order by p.seq`,
    );
    const sites = (await client.query('select id, name, address from sites where org_id = $1 order by name', [orgId])).rows;
    const next = Math.max(cursor, ...[...inspections, ...findings, ...photos].map((r) => r.seq as number));
    return { cursor: next, sites, inspections, findings, photos };
  }
}
