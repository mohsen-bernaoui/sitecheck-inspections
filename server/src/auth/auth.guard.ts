import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

export const UserId = createParamDecorator(
  (_: unknown, context: ExecutionContext): number => context.switchToHttp().getRequest().userId,
);

/** Every query about sites, records and photos is limited to this organisation. */
export const OrgId = createParamDecorator(
  (_: unknown, context: ExecutionContext): number => context.switchToHttp().getRequest().orgId,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(JwtService) private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    try {
      if (scheme !== 'Bearer') throw new Error('no token');
      const claims = await this.jwt.verifyAsync<{ sub: number; org: number }>(token);
      request.userId = claims.sub;
      request.orgId = claims.org;
      return true;
    } catch {
      throw new UnauthorizedException('Sign in again.');
    }
  }
}
