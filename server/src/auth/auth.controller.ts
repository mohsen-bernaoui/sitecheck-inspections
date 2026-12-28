import { Body, Controller, HttpCode, HttpException, Inject, Ip, Post, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IsEmail, IsString, MaxLength } from 'class-validator';
import { Database } from '../db/database.js';
import { hashPassword, passwordMatches } from './passwords.js';

class Credentials {
  @IsEmail() email!: string;
  @IsString() @MaxLength(200) password!: string;
}

@Controller('auth')
export class AuthController {
  private readonly attempts = new Map<string, number[]>();
  /** Compared against when the email is unknown, so both failures take as long. */
  private readonly decoy = hashPassword('decoy');

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(JwtService) private readonly jwt: JwtService,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: Credentials, @Ip() ip: string) {
    this.slowDown(ip);
    const [user] = await this.db.query<{ id: number; org_id: number; name: string; email: string; password: string }>(
      'select * from users where email = $1',
      [body.email.toLowerCase()],
    );
    const matches = await passwordMatches(body.password, user?.password ?? (await this.decoy));
    if (!user || !matches) throw new UnauthorizedException('That email and password do not match.');
    return {
      token: await this.jwt.signAsync({ sub: user.id, org: user.org_id }),
      user: { id: user.id, name: user.name, email: user.email },
    };
  }

  private slowDown(ip: string): void {
    const now = Date.now();
    const recent = (this.attempts.get(ip) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= 10) throw new HttpException('Too many attempts. Wait a minute.', 429);
    this.attempts.set(ip, [...recent, now]);
  }
}
