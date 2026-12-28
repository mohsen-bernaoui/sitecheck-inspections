import { randomUUID } from 'node:crypto';
import { hashPassword } from './auth/passwords.js';
import { Database } from './db/database.js';
import { history } from './history.js';
import { embed } from './suggest/embedder.js';

/** Demo accounts (public password: local use only), two sites, past defects and one open inspection. */
export async function seed(db: Database): Promise<void> {
  if ((await db.query('select 1 from users limit 1')).length > 0) return;
  const password = await hashPassword('demo1234');
  const embeddings = await Promise.all(history.map(async ([title, note]) => JSON.stringify(await embed(`${title}. ${note}`))));

  await db.write(async (client) => {
    const org = (await client.query("insert into organisations (name) values ('Atlas Safety') returning id")).rows[0]
      .id as number;
    const user = async (name: string, email: string) =>
      (
        await client.query('insert into users (org_id, name, email, password) values ($1, $2, $3, $4) returning id', [
          org, name, email, password,
        ])
      ).rows[0].id as number;
    const sami = await user('Sami Inspector', 'inspector@sitecheck.test');
    await user('Leila Inspector', 'second@sitecheck.test');

    const site = async (name: string, address: string) =>
      (await client.query('insert into sites (org_id, name, address) values ($1, $2, $3) returning id', [org, name, address]))
        .rows[0].id as number;
    const warehouse = await site('Rades warehouse', 'Zone industrielle, Rades');
    const office = await site('Lac 2 offices', 'Les Berges du Lac, Tunis');

    const inspection = async (siteId: number, title: string, status: string) => {
      const id = randomUUID();
      await client.query(
        'insert into inspections (id, site_id, title, status, updated_by) values ($1, $2, $3, $4, $5)',
        [id, siteId, title, status, sami],
      );
      return id;
    };
    const past = await inspection(warehouse, 'Last year safety audit', 'submitted');
    for (const [i, [title, note, severity, fix]] of history.entries()) {
      await client.query(
        `insert into findings (id, inspection_id, title, note, result, severity, fix, updated_by, embedding)
         values ($1, $2, $3, $4, 'defect', $5, $6, $7, $8)`,
        [randomUUID(), past, title, note, severity, fix, sami, embeddings[i]],
      );
    }
    const open = await inspection(office, 'Monthly walk-through', 'open');
    for (const title of ['Fire exits clear', 'Extinguishers in date', 'Electrical panels closed', 'Stairs and rails', 'First aid kit stocked']) {
      await client.query('insert into findings (id, inspection_id, title, updated_by) values ($1, $2, $3, $4)', [
        randomUUID(), open, title, sami,
      ]);
    }
  });
}
