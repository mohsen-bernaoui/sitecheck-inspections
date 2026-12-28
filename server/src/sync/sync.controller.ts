import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsInt, Min } from 'class-validator';
import { AuthGuard, OrgId, UserId } from '../auth/auth.guard.js';
import { Change, SyncService } from './sync.service.js';

class SyncRequest {
  @IsInt() @Min(0) cursor!: number;
  @IsArray() @ArrayMaxSize(100) changes!: Change[];
}

@Controller('sync')
@UseGuards(AuthGuard)
export class SyncController {
  constructor(@Inject(SyncService) private readonly service: SyncService) {}

  @Post()
  @HttpCode(200)
  sync(@UserId() userId: number, @OrgId() orgId: number, @Body() body: SyncRequest) {
    return this.service.sync(userId, orgId, body.cursor, body.changes);
  }
}
