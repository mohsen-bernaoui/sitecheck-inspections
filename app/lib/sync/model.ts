/** Shapes shared with the server's POST /sync, plus what the phone keeps about them. */
export type Kind = 'inspection' | 'finding';
export type Value = string | number | boolean | null;
export type Fields = Record<string, Value>;

export interface Change {
  kind: Kind;
  id: string;
  /** What the phone saw before this change; null for a record it just created. */
  base: Fields | null;
  values: Fields;
}

export interface FieldConflict {
  field: string;
  mine: Value;
  theirs: Value;
  by: string;
}

export type Result =
  | { id: string; status: 'applied' }
  | { id: string; status: 'conflict'; conflicts: FieldConflict[] }
  | { id: string; status: 'rejected'; reason: string };

export interface Site {
  id: number;
  name: string;
  address: string;
}

export interface Inspection {
  id: string;
  site_id: number;
  title: string;
  status: 'open' | 'submitted';
  deleted: boolean;
  updated_by: string | null;
}

export type Severity = 'low' | 'medium' | 'high';

export interface Finding {
  id: string;
  inspection_id: string;
  title: string;
  note: string;
  result: 'unchecked' | 'ok' | 'defect';
  severity: Severity | null;
  fix: string;
  deleted: boolean;
  updated_by: string | null;
}

export interface Photo {
  id: string;
  finding_id: string;
  /** Where the file is on this phone; null for a photo another phone took. */
  uri: string | null;
  state: 'waiting' | 'sent' | 'refused';
}

export interface SyncResponse {
  results: Result[];
  cursor: number;
  sites: Site[];
  inspections: (Inspection & { seq: number })[];
  findings: (Finding & { seq: number })[];
  photos: { id: string; finding_id: string; seq: number }[];
}

/** A change to one record that two people made: the person picks which value stays. */
export interface Conflict {
  record_id: string;
  kind: Kind;
  field: string;
  mine: Value;
  theirs: Value;
  by: string;
}

export interface Problem {
  record_id: string;
  kind: Kind;
  reason: string;
}

/** The server understood the request and said no: sending the same thing again will not help. */
export class Refused extends Error {}
