import 'reflect-metadata';
import { createApp } from './app.module.js';
import { Database } from './db/database.js';
import { seed } from './seed.js';

const app = await createApp();
if (process.env.DEMO_DATA === 'true') await seed(app.get(Database));
await app.listen(Number(process.env.PORT ?? 8600));
