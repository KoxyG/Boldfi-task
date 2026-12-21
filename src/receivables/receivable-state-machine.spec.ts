import { ReceivableStatus as S, Role } from '@prisma/client';
import { decide, Decision } from './receivable-state-machine';

const STATUSES = Object.values(S);
const ROLES = Object.values(Role);
const PARTNER_OR_ADMIN = [Role.FINANCING_PARTNER, Role.ADMIN];

/** §5 written out move by move, independently of the table under test. */
const EXPECTED_MOVES: Array<[S, S, Role[]]> = [
  [S.DRAFT, S.SUBMITTED, [Role.ORIGINATOR, Role.ADMIN]],
  [S.SUBMITTED, S.UNDER_VERIFICATION, [Role.ADMIN]],
  [S.SUBMITTED, S.REJECTED, [Role.ADMIN]],
  [S.UNDER_VERIFICATION, S.VERIFICATION_COMPLETED, [Role.ADMIN]],
  [S.UNDER_VERIFICATION, S.REJECTED, [Role.ADMIN]],
  [S.VERIFICATION_COMPLETED, S.APPROVED, [Role.ADMIN]],
  [S.VERIFICATION_COMPLETED, S.REJECTED, [Role.ADMIN]],
  [S.APPROVED, S.FINANCED, PARTNER_OR_ADMIN],
  [S.FINANCED, S.OVERDUE, PARTNER_OR_ADMIN],
  [S.FINANCED, S.SETTLED, PARTNER_OR_ADMIN],
  [S.OVERDUE, S.UNDER_RECOVERY, PARTNER_OR_ADMIN],
  [S.OVERDUE, S.SETTLED, PARTNER_OR_ADMIN],
  [S.UNDER_RECOVERY, S.SETTLED, PARTNER_OR_ADMIN],
];

function expected(from: S, to: S, role: Role): Decision {
  const move = EXPECTED_MOVES.find(([f, t]) => f === from && t === to);
  if (!move) return 'INVALID_MOVE';
  return move[2].includes(role) ? 'ALLOWED' : 'ROLE_NOT_ALLOWED';
}

describe('receivable state machine', () => {
  it.each(STATUSES)('every (to, role) from %s matches §5', (from) => {
    const actual = STATUSES.flatMap((to) => ROLES.map((role) => `${to}/${role}: ${decide(from, to, role)}`));
    const wanted = STATUSES.flatMap((to) => ROLES.map((role) => `${to}/${role}: ${expected(from, to, role)}`));
    expect(actual).toEqual(wanted);
  });

  it('REJECTED and SETTLED are terminal', () => {
    for (const from of [S.REJECTED, S.SETTLED]) {
      for (const to of STATUSES) for (const role of ROLES) expect(decide(from, to, role)).toBe('INVALID_MOVE');
    }
  });

  it('a DEBTOR can never move a receivable', () => {
    for (const from of STATUSES) for (const to of STATUSES) expect(decide(from, to, Role.DEBTOR)).not.toBe('ALLOWED');
  });
});
