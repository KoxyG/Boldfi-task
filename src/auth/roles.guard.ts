import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, SecurityEventType } from '@prisma/client';
import { SecurityException } from '../common/exceptions/security.exception';
import type { AuthUser } from './auth-user';
import { IS_PUBLIC, ROLES } from './decorators';

/** Global guard #2: runs after JwtAuthGuard, so `req.user` is set on every non-public route. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
    if (roles.includes(user.role)) return true;
    throw new SecurityException(SecurityEventType.ROLE_DENIED, 403, 'Your role is not allowed to perform this action', {
      details: { requiredRoles: roles, role: user.role },
    });
  }
}
