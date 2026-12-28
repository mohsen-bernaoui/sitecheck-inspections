import { Controller, Get, Inject } from '@nestjs/common';
import { Database } from './db/database.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Get()
  async health() {
    await this.db.query('select 1');
    return { status: 'ok' };
  }
}
