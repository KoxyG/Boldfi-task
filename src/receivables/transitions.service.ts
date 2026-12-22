import { ConflictException, Injectable } from '@nestjs/common';
import { AuditAction, Prisma, Receivable, ReceivableStatus as S, Role, SecurityEventType, VerificationOutcome } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth-user';
import { toDateOnly, todayUtc } from '../common/dates';
import { SecurityException } from '../common/exceptions/security.exception';
import { toDecimal, toMoney } from '../common/money';
import { validationError } from '../common/pipes/validation.factory';
import { Idempotency } from '../idempotency/idempotency';
import { PrismaService } from '../prisma/prisma.service';
import { accessDenied } from './access';
import { AddVerificationDto } from './dto/add-verification.dto';
import { FinancingPayload, TransitionDto } from './dto/transition.dto';
import { withLockedReceivable } from './locked-write';
import { decide } from './receivable-state-machine';
import { toReceivableResponse, WITH_LATEST_VERIFICATION } from './receivable.presenter';

const ENTITY = 'Receivable';

@Injectable()
export class TransitionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** POST /receivables/:id/transitions (§5). */
  async transition(id: string, dto: TransitionDto, actor: AuthUser, idem?: Idempotency) {
    return withLockedReceivable(this.prisma, id, async (tx, row) => {
      const financing = await tx.financing.findUnique({ where: { receivableId: id }, select: { financingPartnerId: true } });
      this.assertMayAct(actor, row, financing?.financingPartnerId ?? null, dto.toStatus); // 403 ACCESS_DENIED

      const decision = decide(row.status, dto.toStatus, actor.role);
      if (decision === 'INVALID_MOVE') {
        throw new ConflictException({
          message: `Cannot move a receivable from ${row.status} to ${dto.toStatus}`,
          details: { currentStatus: row.status, requestedStatus: dto.toStatus },
        });
      }
      if (decision === 'ROLE_NOT_ALLOWED') {
        throw new SecurityException(SecurityEventType.ROLE_DENIED, 403, `Your role cannot move a receivable to ${dto.toStatus}`, {
          details: { entity: ENTITY, entityId: id, role: actor.role, toStatus: dto.toStatus },
        });
      }

      this.checkPayload(row, dto); // 400
      await this.checkPreconditions(tx, row, dto); // 409

      const updated = await tx.receivable.update({
        where: { id },
        data: { status: dto.toStatus },
        include: WITH_LATEST_VERIFICATION,
      });
      await this.audit.record(tx, {
        entity: ENTITY,
        entityId: id,
        action: AuditAction.STATUS_CHANGED,
        actor,
        reason: dto.reason,
        changes: { status: { old: row.status, new: dto.toStatus } },
      });
      await this.recordSideEffects(tx, row, dto, actor);
      return toReceivableResponse(updated, actor);
    }, idem);
  }

  /** POST /receivables/:id/verifications: ADMIN, while UNDER_VERIFICATION only. */
  async addVerification(id: string, dto: AddVerificationDto, actor: AuthUser, idem?: Idempotency) {
    return withLockedReceivable(this.prisma, id, async (tx, row) => {
      if (row.status !== S.UNDER_VERIFICATION) {
        throw new ConflictException(`Verifications can only be recorded while UNDER_VERIFICATION (current status ${row.status})`);
      }
      const v = await tx.verification.create({
        data: { receivableId: id, outcome: dto.outcome, findings: dto.findings, verifiedById: actor.id },
      });
      await this.audit.record(tx, {
        entity: ENTITY,
        entityId: id,
        action: AuditAction.VERIFICATION_ADDED,
        actor,
        reason: dto.reason,
        changes: { verification: { old: null, new: { id: v.id, outcome: v.outcome, findings: v.findings } } },
      });
      return v;
    }, idem);
  }

  /**
   * Whether the caller may act on this receivable at all. This runs before the status check, so a
   * 409 never tells an outsider a receivable's status.
   */
  private assertMayAct(actor: AuthUser, row: Receivable, partnerOfRecord: string | null, to: S): void {
    switch (actor.role) {
      case Role.ADMIN:
        return;
      case Role.ORIGINATOR:
        if (row.originatorId === actor.originatorId) return;
        break;
      case Role.FINANCING_PARTNER:
        if (partnerOfRecord !== null && partnerOfRecord === actor.financingPartnerId) return;
        // Any partner may finance an APPROVED receivable. A partner that loses that race finds it
        // FINANCED and gets a 409 below, not a 403: it could already see the receivable while APPROVED.
        if (to === S.FINANCED && (row.status === S.APPROVED || row.status === S.FINANCED)) return;
        break;
    }
    throw accessDenied(row.id);
  }

  /** Payload rules that need the invoice: 400 (§5). */
  private checkPayload(row: Receivable, dto: TransitionDto): void {
    const invoiceAmount = toMoney(row.amount);
    if (dto.toStatus === S.FINANCED) {
      const f = dto.financing!;
      if (f.currency !== row.currency) {
        throw validationError('financing.currency', `financing.currency must match the invoice currency (${row.currency})`);
      }
      if (toDecimal(f.advanceAmount).gt(row.amount)) {
        throw validationError('financing.advanceAmount', `financing.advanceAmount must not exceed the invoice amount (${invoiceAmount})`);
      }
    }
    if (dto.toStatus === S.SETTLED) {
      const s = dto.settlement!;
      if (s.currency !== row.currency) {
        throw validationError('settlement.currency', `settlement.currency must match the invoice currency (${row.currency})`);
      }
      if (!toDecimal(s.amountPaid).eq(row.amount)) {
        throw validationError('settlement.amountPaid', `settlement.amountPaid must equal the invoice amount (${invoiceAmount})`);
      }
      const paidAt = new Date(s.paidAt);
      if (paidAt.getTime() > Date.now()) {
        throw validationError('settlement.paidAt', 'settlement.paidAt must not be in the future');
      }
      if (paidAt < row.issueDate) {
        throw validationError(
          'settlement.paidAt',
          `settlement.paidAt must not be before the invoice issue date (${toDateOnly(row.issueDate)})`,
        );
      }
    }
  }

  /** Preconditions: 409 if unmet (§5). */
  private async checkPreconditions(tx: Prisma.TransactionClient, row: Receivable, dto: TransitionDto): Promise<void> {
    switch (dto.toStatus) {
      case S.SUBMITTED:
        if ((await tx.documentReference.count({ where: { receivableId: row.id } })) === 0) {
          throw new ConflictException('Add at least one document before submitting');
        }
        return;
      case S.VERIFICATION_COMPLETED:
        if ((await tx.verification.count({ where: { receivableId: row.id } })) === 0) {
          throw new ConflictException('Record at least one verification before completing verification');
        }
        return;
      case S.APPROVED: {
        const latest = await tx.verification.findFirst({
          where: { receivableId: row.id },
          orderBy: [{ verifiedAt: 'desc' }, { id: 'desc' }],
          select: { outcome: true },
        });
        if (latest?.outcome !== VerificationOutcome.PASSED) {
          throw new ConflictException('The latest verification must be PASSED to approve');
        }
        if (row.possibleDuplicate && dto.acknowledgeDuplicate !== true) {
          throw new ConflictException('This receivable is flagged as a possible duplicate: send acknowledgeDuplicate: true to approve it');
        }
        return;
      }
      case S.OVERDUE: {
        const due = toDateOnly(row.dueDate);
        if (todayUtc() <= due) throw new ConflictException(`A receivable can only become OVERDUE after its due date (${due})`);
        return;
      }
      default:
        return;
    }
  }

  /** The rows a move creates, each with its own audit row in the same transaction. */
  private async recordSideEffects(tx: Prisma.TransactionClient, row: Receivable, dto: TransitionDto, actor: AuthUser) {
    const base = { entity: ENTITY, entityId: row.id, actor, reason: dto.reason };
    switch (dto.toStatus) {
      case S.APPROVED:
        // Kept separate from the STATUS_CHANGED row so the role filter can hide it (§6).
        if (row.possibleDuplicate) {
          await this.audit.record(tx, { ...base, action: AuditAction.DUPLICATE_ACKNOWLEDGED, changes: { duplicateOfId: row.duplicateOfId } });
        }
        return;
      case S.FINANCED: {
        const f = dto.financing!;
        const financingPartnerId = await this.resolvePartner(tx, f, actor);
        const created = await tx.financing.create({
          data: {
            receivableId: row.id,
            financingPartnerId,
            advanceAmount: toDecimal(f.advanceAmount),
            feeRate: toDecimal(f.feeRate),
            reference: f.reference,
            recordedById: actor.id,
          },
        });
        await this.audit.record(tx, {
          ...base,
          action: AuditAction.FINANCING_RECORDED,
          changes: {
            financing: {
              old: null,
              new: {
                id: created.id,
                financingPartnerId,
                advanceAmount: toMoney(created.advanceAmount),
                feeRate: created.feeRate.toFixed(4),
                reference: created.reference,
              },
            },
          },
        });
        return;
      }
      case S.SETTLED: {
        const s = dto.settlement!;
        const created = await tx.settlement.create({
          data: {
            receivableId: row.id,
            amountPaid: toDecimal(s.amountPaid),
            paidAt: new Date(s.paidAt),
            payerReference: s.payerReference,
            recordedById: actor.id,
          },
        });
        await this.audit.record(tx, {
          ...base,
          action: AuditAction.SETTLEMENT_RECORDED,
          changes: {
            settlement: {
              old: null,
              new: {
                id: created.id,
                amountPaid: toMoney(created.amountPaid),
                paidAt: created.paidAt.toISOString(),
                payerReference: created.payerReference,
              },
            },
          },
        });
        return;
      }
      case S.UNDER_RECOVERY: {
        const r = dto.recovery!;
        const created = await tx.recoveryAction.create({
          data: { receivableId: row.id, action: r.action, notes: r.notes, createdById: actor.id },
        });
        await this.audit.record(tx, {
          ...base,
          action: AuditAction.RECOVERY_RECORDED,
          changes: { recoveryAction: { old: null, new: { id: created.id, action: created.action, notes: created.notes } } },
        });
        return;
      }
      default:
        return;
    }
  }

  /** A partner finances as itself (the body value is ignored, §3). An ADMIN must name an existing partner. */
  private async resolvePartner(tx: Prisma.TransactionClient, f: FinancingPayload, actor: AuthUser): Promise<string> {
    if (actor.role === Role.FINANCING_PARTNER) return actor.financingPartnerId!;
    if (!f.financingPartnerId) {
      throw validationError('financing.financingPartnerId', 'financing.financingPartnerId is required when an ADMIN records financing');
    }
    const exists = await tx.financingPartner.findUnique({ where: { id: f.financingPartnerId }, select: { id: true } });
    if (!exists) throw validationError('financing.financingPartnerId', 'No financing partner exists with this id');
    return f.financingPartnerId;
  }
}
