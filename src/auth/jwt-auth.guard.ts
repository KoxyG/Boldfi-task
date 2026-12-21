import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { SecurityEventType } from '@prisma/client';
import { SecurityException } from '../common/exceptions/security.exception';
import { IS_PUBLIC } from './decorators';

/** Global guard #1: every route needs a valid Bearer token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(ctx: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    return isPublic ? true : super.canActivate(ctx);
  }

  handleRequest<T>(err: unknown, user: T, info: unknown): T {
    if (err instanceof SecurityException) throw err;
    if (err || !user) {
      const missing = info instanceof Error && info.message === 'No auth token';
      throw new SecurityException(
        SecurityEventType.TOKEN_INVALID,
        401,
        missing ? 'Authentication required' : 'Invalid or expired token',
      );
    }
    return user;
  }
}
