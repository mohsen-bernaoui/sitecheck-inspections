/**
 * How often does the closest past defect match a description written in different words?
 * Compared with picking the defect that shares the most words. The printed numbers go in the model card.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { history } from '../src/history.js';
import { embed } from '../src/suggest/embedder.js';
import { SIMILAR_ENOUGH } from '../src/suggest/suggest.service.js';

const queries: [string, string][] = [
  ['the back door for emergencies cannot be opened because of stacked goods', 'Fire exit blocked'],
  ['red cylinder was last checked two years ago', 'Extinguisher out of date'],
  ['the fire alarm sensor upstairs stays quiet when tested', 'Smoke detector not responding'],
  ['bare copper showing where the lid of an electrical box is gone', 'Exposed wiring'],
  ['too many plugs daisy chained behind the front counter', 'Overloaded socket'],
  ['backup lamp does not come on when mains is cut', 'Emergency light failed'],
  ['rain is getting in and the ceiling is turning brown', 'Roof leak'],
  ['slow leak from a fitting is making a wet patch below', 'Dripping pipe joint'],
  ['gully will not empty and water pools where lorries unload', 'Blocked drain'],
  ['split in the masonry is getting bigger over the doorway', 'Crack in load-bearing wall'],
  ['balustrade on the upper platform wobbles', 'Damaged guard rail'],
  ['people could catch their feet on a lead lying over the passage', 'Trip hazard on walkway'],
  ['there is nothing to hold on to going down the steps', 'Missing handrail'],
  ['air is not being extracted where forklifts charge', 'Ventilation not running'],
  ['fungus growing where the damp is, hidden by racks', 'Mould on wall'],
  ['a bottle holds an unknown liquid with no label', 'Chemicals unlabelled'],
  ['the medical box has run out of bandages', 'First aid kit empty'],
  ['staff cutting metal with no goggles', 'Protective gear not worn'],
];

/** Things an inspector might type that no past defect answers. */
const offTopic = [
  'the coffee machine is broken', 'quarterly tax return', 'the elevator music is annoying', 'something is wrong',
  'needs painting', 'meeting moved to Thursday', 'the client was very friendly today', 'we need more chairs',
  'internet is slow this morning', 'parking is full', 'lunch order for the team', 'the printer is out of toner',
];

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? []);
const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);

test('finds the right past defect from a paraphrase far more often than word matching', async () => {
  const texts = history.map(([title, note]) => `${title}. ${note}`);
  const vectors = await Promise.all(texts.map(embed));
  let byMeaning = 0;
  let byWords = 0;
  let suggested = 0;
  let inTopThree = 0;
  for (const [query, expected] of queries) {
    const vector = await embed(query);
    const ranked = vectors.map((v, i) => [dot(vector, v), i]).sort((a, b) => b[0] - a[0]);
    const [score, best] = ranked[0];
    // The screen lists up to three past defects above the cut-off.
    if (ranked.slice(0, 3).some(([s, i]) => s >= SIMILAR_ENOUGH && history[i][0] === expected)) inTopThree++;
    if (history[best][0] === expected) {
      byMeaning++;
      if (score >= SIMILAR_ENOUGH) suggested++;
    }
    const overlap = texts.map((text, i) => [[...words(query)].filter((w) => words(text).has(w)).length, i]);
    const [shared, index] = overlap.sort((a, b) => b[0] - a[0])[0];
    if (shared > 0 && history[index][0] === expected) byWords++;
  }

  let answered = 0;
  for (const query of offTopic) {
    const vector = await embed(query);
    if (vectors.some((v) => dot(vector, v) >= SIMILAR_ENOUGH)) answered++;
  }

  console.log(`similar defects: by meaning ${byMeaning} of ${queries.length}, by shared words ${byWords} of ${queries.length}`);
  console.log(`at cut-off ${SIMILAR_ENOUGH}: right defect shown for ${suggested} of ${queries.length}, off-topic answered ${answered} of ${offTopic.length}`);
  console.log(`right defect among the three shown: ${inTopThree} of ${queries.length}`);
  assert.ok(byMeaning > byWords);
  assert.ok(byMeaning / queries.length >= 0.75);
  assert.ok(suggested / queries.length >= 0.75);
  assert.equal(answered, 0);
});
