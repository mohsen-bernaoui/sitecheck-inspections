import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportFileName, reportHtml, summarise } from './report.ts';
import type { Finding } from './sync/model.ts';

const finding = (title: string, extra: Partial<Finding> = {}): Finding => ({
  id: title,
  inspection_id: 'i',
  title,
  note: '',
  result: 'unchecked',
  severity: null,
  fix: '',
  deleted: false,
  updated_by: null,
  ...extra,
});

const findings = [
  finding('Exits are clear', { result: 'defect', severity: 'medium', note: 'Pallets', fix: 'Move them' }),
  finding('Lights work', { result: 'ok' }),
  finding('Wiring', { result: 'defect', severity: 'high' }),
  finding('Handrail'),
];

test('the summary counts what was recorded and names the worst defect first', () => {
  const summary = summarise(findings);
  assert.deepEqual(summary.defects.map((d) => d.title), ['Wiring', 'Exits are clear']);
  assert.equal(summary.text, '2 defects (1 high). 1 item passed, 1 not checked.');
  assert.equal(summarise([finding('a', { result: 'ok' })]).text, 'No defects. 1 item passed.');
  assert.equal(summarise([]).text, 'Nothing has been checked yet.');
});

test('the report shows what people typed as text, never as markup', () => {
  const html = reportHtml({
    title: '<script>alert(1)</script>',
    site: 'A & B',
    address: '"Quoted"',
    inspector: 'Leila',
    date: '27 December 2026',
    findings: [finding('<img src=x onerror=1>', { result: 'defect', note: 'a\nb' })],
    photos: {},
    waiting: 0,
  });
  assert.ok(!html.includes('<script>') && !html.includes('<img src=x'));
  assert.ok(html.includes('A &amp; B') && html.includes('&quot;Quoted&quot;'));
});

test('a report made before everything was sent says so', () => {
  const base = { title: 't', site: 's', address: 'a', inspector: 'i', date: 'd', findings, photos: {} };
  assert.ok(!reportHtml({ ...base, waiting: 0 }).includes('not yet sent'));
  assert.ok(reportHtml({ ...base, waiting: 2 }).includes('2 changes not yet sent to the server'));
});

test('a report that is missing pictures says so to whoever reads it', () => {
  const base = { title: 't', site: 's', address: 'a', inspector: 'i', date: 'd', findings, photos: {}, waiting: 0 };
  assert.match(reportHtml({ ...base, missingPhotos: 2 }), /2 photos taken on another phone are not in this report\./);
  assert.match(reportHtml({ ...base, missingPhotos: 1 }), /1 photo taken on another phone is not in this report\./);
  assert.doesNotMatch(reportHtml(base), /not in this report/);
});

test('the report is named after the inspection and the day, safely', () => {
  const day = new Date('2026-12-27T09:00:00Z');
  assert.equal(reportFileName('Rades fire check', day), 'Rades-fire-check-2026-12-27.pdf');
  assert.equal(reportFileName(' ../A/B: "roof"? #2 ', day), 'A-B-roof-2-2026-12-27.pdf');
  assert.equal(reportFileName('Contrôle électrique', day), 'Contrôle-électrique-2026-12-27.pdf');
  assert.equal(reportFileName('///', day), 'inspection-2026-12-27.pdf');
  assert.ok(reportFileName('a'.repeat(300), day).length < 80);
});
