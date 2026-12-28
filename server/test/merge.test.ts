import assert from 'node:assert/strict';
import { test } from 'node:test';
import { merge } from '../src/sync/merge.js';

const seen = { title: 'Fire exit', note: '', deleted: false };

test('a new record is taken as it comes', () => {
  assert.deepEqual(merge(null, null, { title: 'A' }), { apply: { title: 'A' }, conflicts: [] });
});

test('two people changing different fields both keep their work', () => {
  const server = { ...seen, note: 'blocked by boxes' };

  const result = merge(server, seen, { title: 'Rear fire exit' });

  assert.deepEqual(result, { apply: { title: 'Rear fire exit' }, conflicts: [] });
});

test('two people changing the same field is a conflict, and nothing is overwritten', () => {
  const server = { ...seen, note: 'blocked by boxes' };

  const result = merge(server, seen, { note: 'door jams' });

  assert.deepEqual(result, { apply: {}, conflicts: [{ field: 'note', mine: 'door jams', theirs: 'blocked by boxes' }] });
});

test('the clean part of a change is applied even when another field conflicts', () => {
  const server = { ...seen, note: 'blocked' };

  const result = merge(server, seen, { title: 'Exit B', note: 'jammed' });

  assert.deepEqual(result.apply, { title: 'Exit B' });
  assert.equal(result.conflicts.length, 1);
});

test('sending the same change twice does nothing the second time', () => {
  assert.deepEqual(merge({ ...seen, note: 'x' }, seen, { note: 'x' }), { apply: {}, conflicts: [] });
});

test('a choice made after seeing the other version goes through', () => {
  const server = { ...seen, note: 'theirs' };

  assert.deepEqual(merge(server, { ...seen, note: 'theirs' }, { note: 'mine' }).apply, { note: 'mine' });
});

test('deleting something that changed meanwhile is a conflict', () => {
  const server = { ...seen, note: 'new evidence' };

  assert.equal(merge(server, seen, { deleted: true }).conflicts.length, 1);
  assert.deepEqual(merge(seen, seen, { deleted: true }).apply, { deleted: true });
});

test('editing something deleted meanwhile is a conflict, not a silent loss', () => {
  const result = merge({ ...seen, deleted: true }, seen, { note: 'still broken' });

  assert.deepEqual(result, { apply: {}, conflicts: [{ field: 'deleted', mine: false, theirs: true }] });
});

test('a deleted record can be restored on purpose', () => {
  const gone = { ...seen, deleted: true };

  assert.deepEqual(merge(gone, gone, { deleted: false }).apply, { deleted: false });
});
