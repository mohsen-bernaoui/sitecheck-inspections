import { Fields, Value } from './merge.js';

/** What a phone may write, per kind of record, and what each value must look like. */
type Check = (value: unknown) => boolean;
// PostgreSQL cannot store a NUL byte: refusing it here keeps one bad record from failing a whole sync.
const text = (max: number, min = 0): Check => (v) =>
  typeof v === 'string' && v.length >= min && v.length <= max && !v.includes('\u0000');
const oneOf = (...options: (string | null)[]): Check => (v) => options.includes(v as string | null);
const flag: Check = (v) => typeof v === 'boolean';
const uuid: Check = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const siteId: Check = (v) => Number.isInteger(v) && (v as number) > 0;

export const isUuid = (value: unknown): value is string => uuid(value);

export const kinds = {
  inspection: {
    table: 'inspections',
    /** Joins a record `r` to the site `s` that says whose it is. */
    from: 'inspections r join sites s on s.id = r.site_id',
    /** The parent a new record must have, inside the caller's organisation ($2). */
    parent: { field: 'site_id', sql: 'select 1 from sites where id = $1 and org_id = $2' },
    /** Set once, when the record is created. */
    fixed: { site_id: siteId } as Record<string, Check>,
    editable: { title: text(120, 1), status: oneOf('open', 'submitted'), deleted: flag } as Record<string, Check>,
  },
  finding: {
    table: 'findings',
    from: 'findings r join inspections i on i.id = r.inspection_id join sites s on s.id = i.site_id',
    parent: {
      field: 'inspection_id',
      sql: 'select 1 from inspections i join sites s on s.id = i.site_id where i.id = $1 and s.org_id = $2',
    },
    fixed: { inspection_id: uuid } as Record<string, Check>,
    editable: {
      title: text(120, 1),
      note: text(2000),
      result: oneOf('unchecked', 'ok', 'defect'),
      severity: oneOf(null, 'low', 'medium', 'high'),
      fix: text(2000),
      deleted: flag,
    } as Record<string, Check>,
  },
};

export type Kind = keyof typeof kinds;

/** Returns why a change cannot be accepted, or null. */
const isRecord = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value);

export function problem(kind: string, id: unknown, values: unknown, isNew: boolean, base: unknown = null): string | null {
  if (!Object.hasOwn(kinds, kind)) return 'unknown kind of record';
  if (!uuid(id)) return 'id must be a UUID';
  if (!isRecord(values)) return 'values must be an object';
  if (base != null && !isRecord(base)) return 'base must be an object or null';
  const { fixed, editable } = kinds[kind as Kind];
  for (const [field, value] of Object.entries(values as Record<string, unknown>)) {
    const check = Object.hasOwn(editable, field) ? editable[field] : Object.hasOwn(fixed, field) ? fixed[field] : null;
    if (!check) return `unknown field ${field}`;
    if (!check(value)) return `bad value for ${field}`;
  }
  if (isNew) {
    for (const field of [...Object.keys(fixed), 'title']) {
      if (!(field in (values as object))) return `a new record needs ${field}`;
    }
  }
  return null;
}

export function editableOf(kind: Kind, row: Record<string, Value>): Fields {
  return Object.fromEntries(Object.keys(kinds[kind].editable).map((field) => [field, row[field]]));
}
