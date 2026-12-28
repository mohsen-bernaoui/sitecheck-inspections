import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import pg from 'pg';

export type Client = pg.PoolClient;

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL ?? 'postgres://sitecheck:sitecheck@127.0.0.1:5436/sitecheck',
  });

  async migrate(): Promise<void> {
    await this.pool.query(readFileSync(new URL('../../../src/db/schema.sql', import.meta.url), 'utf8'));
  }

  async query<T extends pg.QueryResultRow>(sql: string, values: unknown[] = []): Promise<T[]> {
    return (await this.pool.query<T>(sql, values)).rows;
  }

  /**
   * A transaction that changes records. Writers take turns, so a change number is never committed after a
   * higher one has been handed to a phone, which would make that phone skip it for good.
   */
  async write<T>(work: (client: Client) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock(7001)');
      const result = await work(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
