import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditAction, AuditLog, Debtor, Originator, Prisma, Role } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { toDateOnly } from '../common/dates';
import { toMoney } from '../common/money';
import { PrismaService } from '../prisma/prisma.service';
import { assertVisible } from './access';
import { verificationStatus } from './receivable.presenter';

const DUPLICATE_ACTIONS: readonly AuditAction[] = [
  AuditAction.DUPLICATE_REJECTED,
  AuditAction.DUPLICATE_FLAGGED,
  AuditAction.DUPLICATE_ACKNOWLEDGED,
  AuditAction.DUPLICATE_CLEARED,
];

/** §6: DUPLICATE_* rows would reveal another originator's receivable, so only ADMIN sees them. */
export function visibleAuditRows<T extends Pick<AuditLog, 'action'>>(rows: T[], viewer: Pick<AuthUser, 'role'>): T[] {
  return viewer.role === Role.ADMIN ? rows : rows.filter((r) => !DUPLICATE_ACTIONS.includes(r.action));
}

const DRR_INCLUDE = {
  originator: true,
  debtor: true,
  documents: { orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }] },
  verifications: { orderBy: [{ verifiedAt: 'desc' }, { id: 'desc' }] },
  financing: { include: { financingPartner: true } },
  settlement: true,
  recoveryActions: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ReceivableInclude;

type DrrRow = Prisma.ReceivableGetPayload<{ include: typeof DRR_INCLUDE }>;

/** The new status recorded on a STATUS_CHANGED row, or undefined if the row has another shape. */
const newStatus = (changes: Prisma.JsonValue): string | undefined => {
  const status = (changes as { status?: { new?: unknown } } | null)?.status?.new;
  return typeof status === 'string' ? status : undefined;
};

const profile = (p: Originator | Debtor) => ({
  id: p.id,
  companyName: p.companyName,
  registrationNumber: p.registrationNumber,
  country: p.country,
  contactName: p.contactName,
  contactEmail: p.contactEmail,
  contactPhone: p.contactPhone,
});

@Injectable()
export class DrrService {
  constructor(private readonly prisma: PrismaService) {}

  /** GET /receivables/:id/drr (§8): 404, then 403 if not visible (§3), then one consistent snapshot. */
  build(id: string, viewer: AuthUser) {
    return this.prisma.$transaction(
      async (tx) => {
        const r = await tx.receivable.findUnique({ where: { id }, include: DRR_INCLUDE });
        if (!r) throw new NotFoundException('Receivable not found');
        await assertVisible(tx, viewer, id);
        const audit = await tx.auditLog.findMany({
          where: { entity: 'Receivable', entityId: id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        return toDrr(r, audit, viewer);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}

function toDrr(r: DrrRow, audit: AuditLog[], viewer: AuthUser) {
  const f = r.financing;
  return {
    identification: {
      id: r.id,
      invoiceNumber: r.invoiceNumber,
      invoiceNumberNormalized: r.invoiceNumberNormalized,
      status: r.status,
      verificationStatus: verificationStatus(r.status, r.verifications[0]?.outcome),
      ...(viewer.role === Role.ADMIN ? { possibleDuplicate: r.possibleDuplicate, duplicateOfId: r.duplicateOfId } : {}),
    },
    originator: profile(r.originator),
    debtor: profile(r.debtor),
    invoice: {
      amount: toMoney(r.amount),
      currency: r.currency,
      issueDate: toDateOnly(r.issueDate),
      dueDate: toDateOnly(r.dueDate),
    },
    documents: r.documents.map((d) => ({
      id: d.id,
      type: d.type,
      uri: d.uri,
      sha256: d.sha256,
      uploadedById: d.uploadedById,
      uploadedAt: d.uploadedAt,
    })),
    verification: r.verifications.map((v) => ({
      id: v.id,
      outcome: v.outcome,
      findings: v.findings,
      source: v.source,
      verifiedById: v.verifiedById,
      verifiedAt: v.verifiedAt,
    })),
    assignment: f
      ? {
          financingPartner: {
            id: f.financingPartner.id,
            companyName: f.financingPartner.companyName,
            country: f.financingPartner.country,
          },
        }
      : null,
    financing: f
      ? {
          advanceAmount: toMoney(f.advanceAmount),
          feeRate: f.feeRate.toFixed(4),
          reference: f.reference,
          financedAt: f.financedAt,
          recordedById: f.recordedById,
        }
      : null,
    settlement: r.settlement
      ? {
          amountPaid: toMoney(r.settlement.amountPaid),
          paidAt: r.settlement.paidAt,
          payerReference: r.settlement.payerReference,
          recordedById: r.settlement.recordedById,
          recordedAt: r.settlement.createdAt,
        }
      : null,
    recovery: r.recoveryActions.map((a) => ({
      id: a.id,
      action: a.action,
      notes: a.notes,
      createdById: a.createdById,
      createdAt: a.createdAt,
    })),
    timestamps: {
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      statusChanges: audit
        .filter((a) => a.action === AuditAction.STATUS_CHANGED)
        .flatMap((a) => {
          const status = newStatus(a.changes);
          return status ? [{ status, at: a.createdAt }] : [];
        }),
    },
    auditHistory: visibleAuditRows(audit, viewer).map((a) => ({
      id: a.id,
      action: a.action,
      changes: a.changes,
      actorId: a.actorId,
      actorRole: a.actorRole,
      reason: a.reason,
      createdAt: a.createdAt,
    })),
  };
}
