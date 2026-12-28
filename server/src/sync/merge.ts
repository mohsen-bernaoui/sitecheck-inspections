/**
 * Three-way merge of one record, field by field. `base` is what the phone saw when the person made the change,
 * `current` is what the server has now, `values` is what the phone wants.
 *
 * A field nobody else touched is applied. A field someone else changed to something different is a conflict and
 * is left alone: a person decides, the server never picks.
 */
export type Value = string | number | boolean | null;
export type Fields = Record<string, Value>;

export interface Conflict {
  field: string;
  mine: Value;
  theirs: Value;
}

export interface Merged {
  apply: Fields;
  conflicts: Conflict[];
}

export function merge(current: Fields | null, base: Fields | null, values: Fields): Merged {
  if (current === null) return { apply: values, conflicts: [] };

  // Editing something that was deleted meanwhile would vanish without anyone knowing.
  if (current.deleted === true && values.deleted !== false && values.deleted !== true) {
    return { apply: {}, conflicts: [{ field: 'deleted', mine: false, theirs: true }] };
  }
  // Deleting is a change to the whole record: refuse if it moved on since the phone saw it.
  if (values.deleted === true && current.deleted !== true) {
    const seen = Object.keys(base ?? {});
    const moved = seen.some((field) => current[field] !== base![field]);
    // With nothing to compare against, there is no telling what would be thrown away.
    if (seen.length === 0 || moved) return { apply: {}, conflicts: [{ field: 'deleted', mine: true, theirs: false }] };
  }

  const apply: Fields = {};
  const conflicts: Conflict[] = [];
  for (const [field, mine] of Object.entries(values)) {
    if (current[field] === mine) continue; // already so, for example the same request sent twice
    if (base !== null && field in base && current[field] === base[field]) apply[field] = mine;
    else conflicts.push({ field, mine, theirs: current[field] });
  }
  return { apply, conflicts };
}
