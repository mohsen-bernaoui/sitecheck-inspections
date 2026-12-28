import { INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtModule } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { Database } from './db/database.js';
import { HealthController } from './health.controller.js';
import { PhotosController } from './photos/photos.controller.js';
import { SuggestController } from './suggest/suggest.controller.js';
import { SuggestService } from './suggest/suggest.service.js';
import { SyncController } from './sync/sync.controller.js';
import { SyncService } from './sync/sync.service.js';

@Module({
  imports: [
    JwtModule.register({
      // Without a configured secret a random one is made at start: nothing to leak, sessions end on restart.
      secret: process.env.JWT_SECRET || randomBytes(32).toString('hex'),
      signOptions: { expiresIn: '30d' },
    }),
  ],
  controllers: [AuthController, SyncController, PhotosController, SuggestController, HealthController],
  providers: [Database, AuthGuard, SyncService, SuggestService],
})
export class AppModule {}

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  // Room for a full batch of offline edits: the default 100 KB would refuse a long day's work for good.
  app.useBodyParser('json', { limit: '2mb' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  app.enableShutdownHooks();
  await app.get(Database).migrate();
  return app;
}
