import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.module.js';
import { hashPassword } from '../src/auth/passwords.js';
import { Database } from '../src/db/database.js';
import { seed } from '../src/seed.js';

let app: INestApplication;
let sami: string;
let leila: string;

const api = () => request(app.getHttpServer());

async function login(email: string): Promise<string> {
  const response = await api().post('/auth/login').send({ email, password: 'demo1234' }).expect(200);
  return `Bearer ${response.body.token}`;
}

async function sync(who: string, changes: object[] = [], cursor = 0) {
  return (await api().post('/sync').set('authorization', who).send({ cursor, changes }).expect(200)).body;
}

const create = (kind: string, id: string, values: object) => ({ kind, id, base: null, values });

before(async () => {
  app = await createApp();
  await app.get(Database).query('drop table if exists photos, findings, inspections, sites, users, organisations cascade');
  await app.get(Database).migrate();
  await seed(app.get(Database));
  await app.init();
  sami = await login('inspector@sitecheck.test');
  leila = await login('second@sitecheck.test');
});

after(async () => app.close());

test('nothing works without signing in, and a wrong password says no more than an unknown email', async () => {
  await api().post('/sync').send({ cursor: 0, changes: [] }).expect(401);
  await api().get('/defects/similar?q=leak').set('authorization', 'Bearer nonsense').expect(401);
  const wrong = await api().post('/auth/login').send({ email: 'inspector@sitecheck.test', password: 'x' }).expect(401);
  const unknown = await api().post('/auth/login').send({ email: 'nobody@sitecheck.test', password: 'x' }).expect(401);
  assert.equal(wrong.body.message, unknown.body.message);
});

test('a first sync downloads everything, the next only what changed', async () => {
  const first = await sync(sami);
  assert.equal(first.sites.length, 2);
  assert.ok(first.findings.length >= 25);

  const second = await sync(sami, [], first.cursor);
  assert.deepEqual([second.inspections.length, second.findings.length, second.cursor], [0, 0, first.cursor]);
});

test('work done offline arrives once, even if it is sent twice', async () => {
  const site = (await sync(sami)).sites[0].id;
  const [inspection, finding] = [randomUUID(), randomUUID()];
  const changes = [
    create('inspection', inspection, { site_id: site, title: 'Night visit' }),
    create('finding', finding, { inspection_id: inspection, title: 'Gate unlocked', result: 'defect' }),
  ];

  const first = await sync(sami, changes);
  const again = await sync(sami, changes, first.cursor);

  assert.deepEqual(first.results.map((r: { status: string }) => r.status), ['applied', 'applied']);
  assert.deepEqual(again.results.map((r: { status: string }) => r.status), ['applied', 'applied']);
  assert.equal(again.findings.length, 0);
});

test('two inspectors editing one finding: different fields merge, the same field is shown to the person', async () => {
  const site = (await sync(sami)).sites[0].id;
  const [inspection, finding] = [randomUUID(), randomUUID()];
  await sync(sami, [
    create('inspection', inspection, { site_id: site, title: 'Shared visit' }),
    create('finding', finding, { inspection_id: inspection, title: 'Panel open' }),
  ]);
  const seen = { title: 'Panel open', note: '', result: 'unchecked' };

  // Leila syncs first. Sami was offline and worked from the same starting point.
  await sync(leila, [{ kind: 'finding', id: finding, base: seen, values: { note: 'Door hinge broken' } }]);
  const mine = await sync(sami, [
    { kind: 'finding', id: finding, base: seen, values: { result: 'defect', note: 'Cover missing' } },
  ]);

  assert.deepEqual(mine.results[0], {
    id: finding,
    status: 'conflict',
    conflicts: [{ field: 'note', mine: 'Cover missing', theirs: 'Door hinge broken', by: 'Leila Inspector' }],
  });
  const stored = mine.findings.find((f: { id: string }) => f.id === finding);
  assert.deepEqual([stored.note, stored.result], ['Door hinge broken', 'defect']);

  // Sami chooses their own note, now knowing what Leila wrote.
  const resolved = await sync(sami, [
    { kind: 'finding', id: finding, base: { note: 'Door hinge broken' }, values: { note: 'Cover missing' } },
  ]);
  assert.equal(resolved.results[0].status, 'applied');
});

test('a bad change is refused on its own, and the good ones next to it still land', async () => {
  const site = (await sync(sami)).sites[0].id;
  const good = randomUUID();

  const result = await sync(sami, [
    create('finding', randomUUID(), { inspection_id: randomUUID(), title: 'Orphan' }),
    create('inspection', randomUUID(), { site_id: site, title: 'x', updated_by: 2 }),
    create('inspection', 'not-a-uuid', { site_id: site, title: 'x' }),
    create('inspection', randomUUID(), { site_id: site, title: 'x', status: 'approved' }),
    create('inspection', randomUUID(), { site_id: site, title: 'a\u0000b' }),
    { kind: 'constructor', id: randomUUID(), base: null, values: {} },
    { kind: 'inspection', id: (await sync(sami)).inspections[0].id, base: 'x', values: { title: 'y' } },
    create('inspection', good, { site_id: site, title: 'Still fine' }),
  ]);

  assert.deepEqual(result.results.map((r: { status: string }) => r.status), [
    'rejected', 'rejected', 'rejected', 'rejected', 'rejected', 'rejected', 'rejected', 'applied',
  ]);
});

test('photos are checked, stored once and listed for the other phones', async () => {
  const data = await sync(sami);
  const finding = data.findings[0].id;
  const id = randomUUID();
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const upload = (body: Buffer, photo = id, target = finding) =>
    api().put(`/photos/${photo}?finding=${target}`).set('authorization', sami).set('content-type', 'image/jpeg').send(body);

  await upload(jpeg).expect(200);
  await upload(jpeg).expect(200);
  await upload(Buffer.from('<script>'), randomUUID()).expect(400);
  await upload(jpeg, randomUUID(), randomUUID()).expect(404);

  const after = await sync(leila, [], data.cursor);
  assert.deepEqual(after.photos.map((p: { id: string }) => p.id), [id]);
  const got = await api().get(`/photos/${id}`).set('authorization', leila).expect(200);
  assert.equal(got.headers['content-type'], 'image/jpeg');
});

test('a new defect gets the fix that was used for a similar one', async () => {
  const response = await api()
    .get('/defects/similar')
    .query({ q: 'boxes piled up in front of the emergency door' })
    .set('authorization', sami)
    .expect(200);

  assert.equal(response.body.matches[0].title, 'Fire exit blocked');
  assert.equal(response.body.suggestion.severity, 'high');
  assert.match(response.body.suggestion.fix, /Clear the exit/);
});

test('says nothing rather than guess when no past defect is close', async () => {
  const response = await api().get('/defects/similar?q=the cafeteria menu is boring').set('authorization', sami).expect(200);

  assert.deepEqual(response.body, { matches: [], suggestion: null });
});

test('another organisation sees none of it and can change none of it', async () => {
  const db = app.get(Database);
  const [org] = await db.query<{ id: number }>("insert into organisations (name) values ('Other Co') returning id");
  await db.query('insert into users (org_id, name, email, password) values ($1, $2, $3, $4)', [
    org.id, 'Rival', 'rival@other.test', await hashPassword('demo1234'),
  ]);
  await db.query('insert into sites (org_id, name, address) values ($1, $2, $3)', [org.id, 'Other yard', 'Sfax']);
  const rival = await login('rival@other.test');
  const ours = await sync(sami);
  const theirs = await sync(rival);

  assert.deepEqual(theirs.sites.map((s: { name: string }) => s.name), ['Other yard']);
  assert.deepEqual([theirs.inspections, theirs.findings, theirs.photos], [[], [], []]);

  const finding = ours.findings[0];
  const inspection = ours.inspections[0];
  const attempts = await sync(rival, [
    { kind: 'finding', id: finding.id, base: { title: finding.title }, values: { title: 'Taken over' } },
    create('finding', randomUUID(), { inspection_id: inspection.id, title: 'Planted' }),
    create('inspection', randomUUID(), { site_id: ours.sites[0].id, title: 'Planted' }),
    create('inspection', inspection.id, { site_id: theirs.sites[0].id, title: 'Same id' }),
  ]);
  assert.deepEqual(attempts.results.map((r: { status: string }) => r.status), [
    'rejected', 'rejected', 'rejected', 'rejected',
  ]);
  const after = await sync(sami, [], ours.cursor);
  assert.deepEqual([after.inspections, after.findings], [[], []]);

  await api().get(`/photos/${ours.photos[0].id}`).set('authorization', rival).expect(404);
  await api().put(`/photos/${randomUUID()}?finding=${finding.id}`).set('authorization', rival)
    .set('content-type', 'image/jpeg').send(Buffer.from([0xff, 0xd8, 0xff, 0xe0])).expect(404);
  const similar = await api().get('/defects/similar').query({ q: 'Fire exit blocked by pallets' })
    .set('authorization', rival).expect(200);
  assert.deepEqual(similar.body.matches, []);
});

test('a long day offline still uploads: 25 findings with long notes in one request', async () => {
  const data = await sync(sami);
  const inspection = randomUUID();
  const note = 'é'.repeat(2000);
  const changes = [
    create('inspection', inspection, { site_id: data.sites[0].id, title: 'Full audit' }),
    ...Array.from({ length: 25 }, () =>
      create('finding', randomUUID(), { inspection_id: inspection, title: 'Item', note, fix: note }),
    ),
  ];
  const sent = await sync(sami, changes);
  assert.ok(sent.results.every((r: { status: string }) => r.status === 'applied'));
});
