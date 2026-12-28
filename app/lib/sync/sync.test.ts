/**
 * The phone's sync engine against the real server: `docker compose up -d api`, then `npm test`.
 * Each "phone" is its own in-memory SQLite database.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { type Api, syncer } from './engine.ts';
import { Refused, type SyncResponse } from './model.ts';
import { BATCH, Store } from './store.ts';

const server = process.env.SITECHECK_URL ?? 'http://127.0.0.1:8600';
const tokens: Record<string, string> = {};

async function call(path: string, init: RequestInit): Promise<Response> {
  const response = await fetch(server + path, init);
  if (response.status >= 400 && response.status < 500) throw new Refused(`${path}: ${response.status}`);
  assert.ok(response.ok, `${path}: ${response.status}`);
  return response;
}

before(async () => {
  for (const who of ['inspector', 'second']) {
    const response = await call('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${who}@sitecheck.test`, password: 'demo1234' }),
    });
    tokens[who] = ((await response.json()) as { token: string }).token;
  }
});

function apiFor(who: string): Api {
  const authorization = () => ({ authorization: `Bearer ${tokens[who]}` });
  return {
    async sync(cursor, changes) {
      const response = await call('/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authorization() },
        body: JSON.stringify({ cursor, changes }),
      });
      return (await response.json()) as SyncResponse;
    },
    async upload(photoId, findingId, uri) {
      // In tests the "file" is either a tiny JPEG or something that is not a picture at all.
      const bytes = uri === 'broken' ? new TextEncoder().encode('not a photo') : new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
      await call(`/photos/${photoId}?finding=${findingId}`, {
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg', ...authorization() },
        body: bytes,
      });
    },
  };
}

async function phone(who = 'inspector', api: Api = apiFor(who)) {
  const db = new DatabaseSync(':memory:');
  const store = new Store({
    run: async (sql, params = []) => db.prepare(sql).run(...params),
    all: async <T>(sql: string, params: (string | number | null)[] = []) => db.prepare(sql).all(...params) as T[],
  });
  await store.init();
  return { store, api, sync: syncer(store, api) };
}

/** A new inspection with one finding, already on the server, and two phones that both have it. */
async function sharedFinding() {
  const [leila, sami] = [await phone('inspector'), await phone('second')];
  await leila.sync();
  const [site] = await leila.store.sites();
  const inspection = randomUUID();
  const finding = randomUUID();
  await leila.store.edit('inspection', inspection, { site_id: site.id, title: `Visit ${finding.slice(0, 8)}` });
  await leila.store.edit('finding', finding, { inspection_id: inspection, title: 'Door hinge', note: 'Hinge broken' });
  await leila.sync();
  await sami.sync();
  return { leila, sami, inspection, finding };
}

test('work done offline is queued, then reaches the other phone', async () => {
  const leila = await phone();
  await leila.sync();
  const [site] = await leila.store.sites();
  const inspection = randomUUID();
  await leila.store.edit('inspection', inspection, { site_id: site.id, title: 'Roof check' });
  await leila.store.edit('finding', randomUUID(), { inspection_id: inspection, title: 'Loose tile', result: 'defect' });
  assert.equal(await leila.store.waiting(), 2);

  assert.deepEqual(await leila.sync(), { sent: 2, conflicts: 0, refused: 0, photos: 0 });
  assert.equal(await leila.store.waiting(), 0);
  const sami = await phone('second');
  await sami.sync();
  assert.deepEqual((await sami.store.findings(inspection)).map((f) => [f.title, f.result, f.updated_by !== null]), [
    ['Loose tile', 'defect', true],
  ]);
});

test('two people changing different fields both keep their work', async () => {
  const { leila, sami, finding } = await sharedFinding();
  await leila.store.edit('finding', finding, { note: 'Upper hinge broken' });
  await sami.store.edit('finding', finding, { severity: 'high' });
  await leila.sync();
  assert.equal((await sami.sync()).conflicts, 0);
  await leila.sync();

  for (const { store } of [leila, sami]) {
    const row = await store.finding(finding);
    assert.deepEqual([row?.note, row?.severity], ['Upper hinge broken', 'high']);
  }
});

test('the same field changed twice is put to the person, who can keep theirs or mine', async () => {
  for (const keep of ['mine', 'theirs'] as const) {
    const { leila, sami, finding } = await sharedFinding();
    await leila.store.edit('finding', finding, { note: 'Leila: hinge sheared' });
    await sami.store.edit('finding', finding, { note: 'Sami: screws missing' });
    await leila.sync();
    assert.equal((await sami.sync()).conflicts, 1);

    const [conflict] = await sami.store.conflicts();
    assert.deepEqual([conflict.field, conflict.mine, conflict.theirs], ['note', 'Sami: screws missing', 'Leila: hinge sheared']);
    assert.equal((await sami.store.finding(finding))?.note, 'Leila: hinge sheared');

    await sami.store.resolve(finding, 'note', keep);
    assert.equal((await sami.sync()).conflicts, 0);
    await leila.sync();
    const expected = keep === 'mine' ? 'Sami: screws missing' : 'Leila: hinge sheared';
    assert.equal((await leila.store.finding(finding))?.note, expected);
    assert.deepEqual(await sami.store.conflicts(), []);
  }
});

test('an edit made while the upload is on its way is sent next time, without a false conflict', async () => {
  const { leila, sami, finding } = await sharedFinding();
  const real = apiFor('inspector');
  let during: (() => Promise<void>) | null = () => leila.store.edit('finding', finding, { note: 'second thought' });
  const slow = syncer(leila.store, {
    ...real,
    async sync(cursor, changes) {
      const response = await real.sync(cursor, changes);
      await during?.();
      during = null;
      return response;
    },
  });
  await leila.store.edit('finding', finding, { note: 'first thought' });
  await slow();
  assert.equal((await leila.store.finding(finding))?.note, 'second thought');
  assert.equal(await leila.store.waiting(), 1);

  assert.equal((await slow()).conflicts, 0);
  await sami.sync();
  assert.equal((await sami.store.finding(finding))?.note, 'second thought');
});

test('a lost answer keeps the queue, and sending it all again changes nothing', async () => {
  const { leila, inspection, finding } = await sharedFinding();
  const real = apiFor('inspector');
  const dropsTheAnswer = syncer(leila.store, {
    ...real,
    async sync(cursor, changes) {
      await real.sync(cursor, changes);
      throw new TypeError('network lost');
    },
  });
  await leila.store.edit('finding', finding, { severity: 'low' });
  const added = randomUUID();
  await leila.store.edit('finding', added, { inspection_id: inspection, title: 'Second item' });
  await assert.rejects(dropsTheAnswer(), /network lost/);
  assert.equal(await leila.store.waiting(), 2);

  assert.deepEqual(await leila.sync(), { sent: 2, conflicts: 0, refused: 0, photos: 0 });
  assert.equal((await leila.store.findings(inspection)).length, 2);
});

test('editing something another person deleted can bring it back with the edit', async () => {
  const { leila, sami, inspection, finding } = await sharedFinding();
  await leila.store.edit('finding', finding, { deleted: true });
  await leila.sync();
  await sami.store.edit('finding', finding, { note: 'Still broken today' });
  assert.equal((await sami.sync()).conflicts, 1);
  assert.deepEqual(await sami.store.findings(inspection), []);

  await sami.store.resolve(finding, 'deleted', 'mine');
  await sami.sync();
  await leila.sync();
  assert.deepEqual((await leila.store.findings(inspection)).map((f) => f.note), ['Still broken today']);
});

test('deleting something that changed meanwhile asks first', async () => {
  const { leila, sami, inspection, finding } = await sharedFinding();
  await sami.store.edit('finding', finding, { note: 'Now the frame is cracked too' });
  await sami.sync();
  await leila.store.edit('finding', finding, { deleted: true });
  assert.equal((await leila.sync()).conflicts, 1);
  assert.equal((await leila.store.findings(inspection)).length, 1);

  await leila.store.resolve(finding, 'deleted', 'mine');
  assert.equal((await leila.sync()).conflicts, 0);
  await sami.sync();
  assert.deepEqual(await sami.store.findings(inspection), []);
});

test('something created and deleted offline is never sent', async () => {
  const { leila, inspection } = await sharedFinding();
  const scrap = randomUUID();
  await leila.store.edit('finding', scrap, { inspection_id: inspection, title: 'Typo' });
  await leila.store.addPhoto(randomUUID(), scrap, 'file:///typo.jpg');
  await leila.store.edit('finding', scrap, { deleted: true });
  assert.equal(await leila.store.waiting(), 0);
});

test('a refused change is shown and does not hold back the rest', async () => {
  const { leila, inspection, finding } = await sharedFinding();
  await leila.store.edit('finding', finding, { title: 'x'.repeat(200) });
  const good = randomUUID();
  await leila.store.edit('finding', good, { inspection_id: inspection, title: 'Fine' });
  assert.equal((await leila.sync()).refused, 1);
  assert.deepEqual((await leila.store.problems()).map((p) => [p.record_id, p.reason]), [[finding, 'bad value for title']]);
  assert.equal(await leila.store.waiting(), 0);

  await leila.store.edit('finding', finding, { title: 'Door hinge, upper' });
  assert.equal((await leila.sync()).refused, 0);
  assert.deepEqual(await leila.store.problems(), []);
});

test('photos go after their finding, and a bad one does not block a good one', async () => {
  const { leila, sami, finding } = await sharedFinding();
  await leila.store.addPhoto(randomUUID(), finding, 'broken');
  await leila.store.addPhoto(randomUUID(), finding, 'file:///good.jpg');

  assert.equal((await leila.sync()).photos, 1);
  assert.deepEqual((await leila.store.photos(finding)).map((p) => p.state), ['refused', 'sent']);
  await sami.sync();
  assert.deepEqual((await sami.store.photos(finding)).map((p) => [p.uri, p.state]), [[null, 'sent']]);
});

test('more work than one request holds is sent in several', async () => {
  const { leila, sami, inspection } = await sharedFinding();
  for (let i = 0; i < BATCH + 5; i++) {
    await leila.store.edit('finding', randomUUID(), { inspection_id: inspection, title: `Item ${i}` });
  }
  assert.equal((await leila.sync()).sent, BATCH + 5);
  await sami.sync();
  assert.equal((await sami.store.findings(inspection)).length, BATCH + 6);
});

test('findings of a refused inspection go out once the inspection is fixed', async () => {
  const leila = await phone();
  await leila.sync();
  const [site] = await leila.store.sites();
  const inspection = randomUUID();
  await leila.store.edit('inspection', inspection, { site_id: site.id, title: 'x'.repeat(200) });
  await leila.store.edit('finding', randomUUID(), { inspection_id: inspection, title: 'Cracked wall' });
  await leila.sync();

  await leila.store.edit('inspection', inspection, { title: 'North wing' });
  assert.equal((await leila.sync()).refused, 0);
  assert.deepEqual(await leila.store.problems(), []);
  const sami = await phone('second');
  await sami.sync();
  assert.deepEqual((await sami.store.findings(inspection)).map((f) => f.title), ['Cracked wall']);
});

test('deleting a new record while it is uploading still deletes it on the server', async () => {
  const { leila, sami, inspection } = await sharedFinding();
  const real = apiFor('inspector');
  const extra = randomUUID();
  let during: (() => Promise<void>) | null = () => leila.store.edit('finding', extra, { deleted: true });
  const slow = syncer(leila.store, {
    ...real,
    async sync(cursor, changes) {
      const response = await real.sync(cursor, changes);
      await during?.();
      during = null;
      return response;
    },
  });
  await leila.store.edit('finding', extra, { inspection_id: inspection, title: 'Added by mistake' });
  await slow();
  await slow();
  await sami.sync();
  assert.equal((await leila.store.findings(inspection)).length, 1);
  assert.equal((await sami.store.findings(inspection)).length, 1);
});

/** The server saves the request, then the reply is lost on the way back. */
function losesTheAnswer(store: Store, who = 'inspector') {
  const real = apiFor(who);
  return syncer(store, {
    ...real,
    async sync(cursor, changes) {
      await real.sync(cursor, changes);
      throw new TypeError('network lost');
    },
  });
}

test('editing again after a lost answer is not a conflict with yourself', async () => {
  const { leila, sami, inspection, finding } = await sharedFinding();
  const added = randomUUID();
  await leila.store.edit('finding', finding, { note: 'first thought' });
  await leila.store.edit('finding', added, { inspection_id: inspection, title: 'New item' });
  await assert.rejects(losesTheAnswer(leila.store)(), /network lost/);

  await leila.store.edit('finding', finding, { note: 'second thought' });
  await leila.store.edit('finding', added, { title: 'New item, renamed', severity: 'high' });
  assert.equal((await leila.sync()).conflicts, 0);
  assert.equal((await leila.sync()).conflicts, 0);

  assert.equal(await leila.store.waiting(), 0);
  await sami.sync();
  assert.equal((await sami.store.finding(finding))?.note, 'second thought');
  const item = await sami.store.finding(added);
  assert.deepEqual([item?.title, item?.severity], ['New item, renamed', 'high']);
});

test('deleting a new record after a lost answer deletes it on the server too', async () => {
  const { leila, sami, inspection } = await sharedFinding();
  const extra = randomUUID();
  await leila.store.edit('finding', extra, { inspection_id: inspection, title: 'Added by mistake' });
  await assert.rejects(losesTheAnswer(leila.store)(), /network lost/);

  await leila.store.edit('finding', extra, { deleted: true });
  await leila.sync();
  await leila.sync();
  await sami.sync();

  assert.equal((await leila.store.findings(inspection)).length, 1);
  assert.equal((await sami.store.findings(inspection)).length, 1);
});

test('a detail added to a new record while it uploads is not a conflict', async () => {
  const { leila, sami, inspection } = await sharedFinding();
  const real = apiFor('inspector');
  const extra = randomUUID();
  let during: (() => Promise<void>) | null = () => leila.store.edit('finding', extra, { note: 'typed during upload' });
  const slow = syncer(leila.store, {
    ...real,
    async sync(cursor, changes) {
      const response = await real.sync(cursor, changes);
      await during?.();
      during = null;
      return response;
    },
  });
  await leila.store.edit('finding', extra, { inspection_id: inspection, title: 'New item' });
  await slow();
  assert.equal((await slow()).conflicts, 0);
  await sami.sync();
  assert.equal((await sami.store.finding(extra))?.note, 'typed during upload');
});

test('a change someone else made after a lost answer is still put to the person', async () => {
  const { leila, sami, finding } = await sharedFinding();
  await leila.store.edit('finding', finding, { note: 'mine, sent' });
  await assert.rejects(losesTheAnswer(leila.store)(), /network lost/);
  await sami.sync();
  await sami.store.edit('finding', finding, { note: 'theirs, later' });
  await sami.sync();

  await leila.store.edit('finding', finding, { note: 'mine, newer' });
  await leila.sync();
  await leila.sync();

  assert.deepEqual((await leila.store.conflicts()).map((c) => [c.field, c.mine, c.theirs]), [
    ['note', 'mine, newer', 'theirs, later'],
  ]);
});
