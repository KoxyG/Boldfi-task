import { AuditAction, Role } from '@prisma/client';
import { visibleAuditRows } from './drr.service';

describe('visibleAuditRows', () => {
  const rows = Object.values(AuditAction).map((action) => ({ action }));

  it('ADMIN sees every row', () => {
    expect(visibleAuditRows(rows, { role: Role.ADMIN })).toEqual(rows);
  });

  it.each([Role.ORIGINATOR, Role.FINANCING_PARTNER, Role.DEBTOR])('%s sees no DUPLICATE_* row', (role) => {
    const actions = visibleAuditRows(rows, { role }).map((r) => r.action);
    expect(actions.some((a) => a.startsWith('DUPLICATE_'))).toBe(false);
    expect(actions).toHaveLength(rows.length - 4);
  });
});
