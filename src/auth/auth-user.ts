import { Role, User } from '@prisma/client';

/** The authenticated principal attached to `req.user` (loaded fresh from the DB on every request). */
export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  originatorId: string | null;
  debtorId: string | null;
  financingPartnerId: string | null;
}

export interface JwtClaims {
  sub: string;
  role: Role;
  orgId: string | null;
}

export const toAuthUser = (u: User): AuthUser => ({
  id: u.id,
  email: u.email,
  role: u.role,
  originatorId: u.originatorId,
  debtorId: u.debtorId,
  financingPartnerId: u.financingPartnerId,
});

export const orgIdOf = (u: Pick<User, 'originatorId' | 'debtorId' | 'financingPartnerId'>): string | null =>
  u.originatorId ?? u.debtorId ?? u.financingPartnerId ?? null;

/** What the API returns for a user: never the password hash. */
export const toPublicUser = (u: User) => ({
  id: u.id,
  email: u.email,
  role: u.role,
  isActive: u.isActive,
  originatorId: u.originatorId,
  debtorId: u.debtorId,
  financingPartnerId: u.financingPartnerId,
  createdAt: u.createdAt,
});
