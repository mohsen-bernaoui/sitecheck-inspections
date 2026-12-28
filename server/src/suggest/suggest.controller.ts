import { BadRequestException, Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, OrgId } from '../auth/auth.guard.js';
import { isUuid } from '../sync/fields.js';
import { SuggestService } from './suggest.service.js';

@Controller('defects')
@UseGuards(AuthGuard)
export class SuggestController {
  constructor(@Inject(SuggestService) private readonly suggest: SuggestService) {}

  @Get('similar')
  async similar(@OrgId() orgId: number, @Query('q') q: string, @Query('exclude') exclude?: string) {
    if (typeof q !== 'string' || q.trim().length < 3 || q.length > 500) {
      throw new BadRequestException('Describe the defect in 3 to 500 characters.');
    }
    const matches = await this.suggest.similar(orgId, q.trim(), isUuid(exclude) ? exclude : undefined);
    return { matches, suggestion: SuggestService.suggestion(matches) };
  }
}
