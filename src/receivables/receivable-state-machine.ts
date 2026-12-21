import { ReceivableStatus as S, Role } from '@prisma/client';

export interface TransitionRule {
  from: readonly S[];
  to: S;
  roles: readonly Role[];
}

/**
 * §5 lifecycle as data. Ownership (owning originator, partner of record), preconditions and
 * payload rules need the stored row, so TransitionsService checks those.
 */
export const TRANSITIONS: readonly TransitionRule[] = [
  { from: [S.DRAFT], to: S.SUBMITTED, roles: [Role.ORIGINATOR, Role.ADMIN] },
  { from: [S.SUBMITTED], to: S.UNDER_VERIFICATION, roles: [Role.ADMIN] },
  { from: [S.UNDER_VERIFICATION], to: S.VERIFICATION_COMPLETED, roles: [Role.ADMIN] },
  { from: [S.VERIFICATION_COMPLETED], to: S.APPROVED, roles: [Role.ADMIN] },
  { from: [S.SUBMITTED, S.UNDER_VERIFICATION, S.VERIFICATION_COMPLETED], to: S.REJECTED, roles: [Role.ADMIN] },
  { from: [S.APPROVED], to: S.FINANCED, roles: [Role.FINANCING_PARTNER, Role.ADMIN] },
  { from: [S.FINANCED], to: S.OVERDUE, roles: [Role.FINANCING_PARTNER, Role.ADMIN] },
  { from: [S.OVERDUE], to: S.UNDER_RECOVERY, roles: [Role.FINANCING_PARTNER, Role.ADMIN] },
  { from: [S.FINANCED, S.OVERDUE, S.UNDER_RECOVERY], to: S.SETTLED, roles: [Role.FINANCING_PARTNER, Role.ADMIN] },
];

/** INVALID_MOVE → 409. ROLE_NOT_ALLOWED → 403. */
export type Decision = 'ALLOWED' | 'INVALID_MOVE' | 'ROLE_NOT_ALLOWED';

export function decide(from: S, to: S, role: Role): Decision {
  const rule = TRANSITIONS.find((t) => t.to === to && t.from.includes(from));
  if (!rule) return 'INVALID_MOVE';
  return rule.roles.includes(role) ? 'ALLOWED' : 'ROLE_NOT_ALLOWED';
}
