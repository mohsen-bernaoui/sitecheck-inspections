import {
  BadRequestException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Put, Query, Req,
  StreamableFile, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthGuard, OrgId } from '../auth/auth.guard.js';
import { isUuid } from '../sync/fields.js';
import { Database } from '../db/database.js';

const MAX_BYTES = 5 * 1024 * 1024;
/** From a finding `f` to the site `s` that says whose it is. */
const TO_SITE = 'join inspections i on i.id = f.inspection_id join sites s on s.id = i.site_id';

/** Only real JPEG or PNG files are stored, whatever the request claims to be. */
function imageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

@Controller('photos')
@UseGuards(AuthGuard)
export class PhotosController {
  constructor(@Inject(Database) private readonly db: Database) {}

  /** The phone picks the id, so uploading again after a lost reply changes nothing. */
  @Put(':id')
  async put(
    @OrgId() orgId: number,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('finding') finding: string,
    @Req() request: Request,
  ) {
    if (!isUuid(finding)) throw new BadRequestException('finding must be a UUID');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new BadRequestException('Photos can be at most 5 MB.');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const mime = imageType(bytes);
    if (!mime) throw new BadRequestException('Only JPEG and PNG photos are accepted.');
    return this.db.write(async (client) => {
      const known = await client.query(`select 1 from findings f ${TO_SITE} where f.id = $1 and s.org_id = $2`, [finding, orgId]);
      if (known.rowCount === 0) throw new NotFoundException('Send the finding before its photos.');
      await client.query(
        'insert into photos (id, finding_id, mime, bytes) values ($1, $2, $3, $4) on conflict (id) do nothing',
        [id, finding, mime, bytes],
      );
      return { id };
    });
  }

  @Get(':id')
  async get(@OrgId() orgId: number, @Param('id', ParseUUIDPipe) id: string) {
    const [photo] = await this.db.query<{ mime: string; bytes: Buffer }>(
      `select p.mime, p.bytes from photos p join findings f on f.id = p.finding_id ${TO_SITE}
        where p.id = $1 and s.org_id = $2`,
      [id, orgId],
    );
    if (!photo) throw new NotFoundException();
    return new StreamableFile(photo.bytes, { type: photo.mime });
  }
}
