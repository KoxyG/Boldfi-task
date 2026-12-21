import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { AuthUser } from './auth-user';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';

/** Skips JWT authentication (login, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts a route to these roles. A route without @Roles is denied to everyone (default-deny); use ANY_ROLE to open it to every authenticated user. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Every role; for routes any authenticated user may call (e.g. /auth/me). */
export const ANY_ROLE = Object.values(Role);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest<{ user: AuthUser }>().user,
);
