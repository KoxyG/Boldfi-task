import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditAction, Prisma, Receivable, ReceivableStatus, Role } from '@prisma/client';
import { AuditService, fieldChanges } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth-user';
import { parseDateOnly, toDateOnly } from '../common/dates';
import { definedFields } from '../common/defined-fields';
import { Page } from '../common/dto/pagination.query';
import { toDecimal, toMoney } from '../common/money';
import { validationError } from '../common/pipes/validation.factory';
import { Idempotency, runIdempotent } from '../idempotency/idempotency';
import { PrismaService } from '../prisma/prisma.service';
import { assertOwnerOrAdmin, assertVisible, visibleTo } from './access';
import { AddDocumentDto } from './dto/add-document.dto';
import { CreateReceivableDto } from './dto/create-receivable.dto';
import { ListReceivablesQuery } from './dto/list-receivables.query';
import { UpdateReceivableDto } from './dto/update-receivable.dto';
import {
  findHardDuplicate,
  findPossibleDuplicate,
  HardDuplicateError,
  isInvoiceKeyViolation,
  Terms,
} from './duplicate-detector';
import { normalizeInvoiceNumber } from './invoice-number';
import { withLockedReceivable } from './locked-write';
import { toReceivableResponse, WITH_LATEST_VERIFICATION } from './receivable.presenter';

const ENTITY = 'Receivable';
const DUPLICATE_MESSAGE = 'An invoice with this number already exists for this originator and debtor';

const termsOf = (r: Receivable): Terms => ({
  originatorId: r.originatorId,
  debtorId: r.debtorId,
  invoiceNumber: r.invoiceNumber,
  amount: toMoney(r.amount),
  currency: r.currency,
  issueDate: toDateOnly(r.issueDate),
  dueDate: toDateOnly(r.dueDate),
});

const toData = (t: Terms) => ({
  ...t,
  invoiceNumberNormalized: normalizeInvoiceNumber(t.invoiceNumber),
  amount: toDecimal(t.amount),
  issueDate: parseDateOnly(t.issueDate),
  dueDate: parseDateOnly(t.dueDate),
});

type FlagState = Pick<Receivable, 'id' | 'possibleDuplicate' | 'duplicateOfId'>;

@Injectable()
export class ReceivablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateReceivableDto, actor: AuthUser, idem?: Idempotency) {
    const terms: Terms = {
      originatorId: await this.resolveOriginator(dto, actor),
      debtorId: dto.debtorId,
      invoiceNumber: dto.invoiceNumber,
      amount: toMoney(toDecimal(dto.amount)),
      currency: dto.currency,
      issueDate: dto.issueDate,
      dueDate: dto.dueDate,
    };
    await this.assertDebtorExists(this.prisma, terms.debtorId);
    const data = toData(terms);

    // A replay returns before the duplicate check, so a keyed retry writes no DUPLICATE_REJECTED row.
    return this.rejectingDuplicates(actor, () =>
      this.prisma.$transaction((tx) => runIdempotent(tx, idem, async () => {
        await this.assertNotHardDuplicate(tx, terms);
        const match = await findPossibleDuplicate(tx, data);
        const row = await this.uniqueOrDuplicate(terms, () =>
          tx.receivable.create({
            data: { ...data, possibleDuplicate: match !== null, duplicateOfId: match?.id ?? null },
            include: WITH_LATEST_VERIFICATION,
          }),
        );
        await this.audit.record(tx, {
          entity: ENTITY,
          entityId: row.id,
          action: AuditAction.CREATED,
          actor,
          reason: dto.reason,
          changes: fieldChanges({}, terms), // never the duplicate flag (§6)
        });
        // A new row starts unflagged; the audit row shows the flag being set.
        if (match) await this.recordFlagged(tx, { id: row.id, possibleDuplicate: false, duplicateOfId: null }, match.id, actor);
        return toReceivableResponse(row, actor);
      })),
    );
  }

  async list(q: ListReceivablesQuery, actor: AuthUser): Promise<Page<ReturnType<typeof toReceivableResponse>>> {
    const where: Prisma.ReceivableWhereInput = {
      AND: [visibleTo(actor), q.status ? { status: q.status } : {}, q.debtorId ? { debtorId: q.debtorId } : {}],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.receivable.findMany({
        where,
        include: WITH_LATEST_VERIFICATION,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.receivable.count({ where }),
    ]);
    return { items: rows.map((r) => toReceivableResponse(r, actor)), page: q.page, pageSize: q.pageSize, total };
  }

  /** 404 if it does not exist, then 403 if the caller may not see it (§5 order). */
  async get(id: string, actor: AuthUser) {
    const row = await this.prisma.receivable.findUnique({ where: { id }, include: WITH_LATEST_VERIFICATION });
    if (!row) throw new NotFoundException('Receivable not found');
    await assertVisible(this.prisma, actor, id);
    return toReceivableResponse(row, actor);
  }

  async update(id: string, dto: UpdateReceivableDto, actor: AuthUser) {
    return this.rejectingDuplicates(actor, () =>
      withLockedReceivable(this.prisma, id, async (tx, row) => {
        assertOwnerOrAdmin(actor, row);
        if (row.status !== ReceivableStatus.DRAFT) {
          throw new ConflictException(`A receivable can only be edited in DRAFT (current status ${row.status})`);
        }

        const { reason, ...sent } = dto;
        const before = termsOf(row);
        const after: Terms = { ...before, ...(definedFields(sent) as Partial<Terms>) };
        if (sent.amount !== undefined) after.amount = toMoney(toDecimal(sent.amount));
        if (after.dueDate < after.issueDate) throw validationError('dueDate', 'dueDate must be on or after issueDate');

        const changes = fieldChanges(before, after);
        if (Object.keys(changes).length === 0) {
          return toReceivableResponse(
            await tx.receivable.findUniqueOrThrow({ where: { id }, include: WITH_LATEST_VERIFICATION }),
            actor,
          );
        }
        if (changes.debtorId) await this.assertDebtorExists(tx, after.debtorId);

        const data = toData(after);
        await this.assertNotHardDuplicate(tx, after, id);
        const match = await findPossibleDuplicate(tx, data, id);
        const updated = await this.uniqueOrDuplicate(after, () =>
          tx.receivable.update({
            where: { id },
            data: { ...data, possibleDuplicate: match !== null, duplicateOfId: match?.id ?? null },
            include: WITH_LATEST_VERIFICATION,
          }),
        );
        await this.audit.record(tx, { entity: ENTITY, entityId: id, action: AuditAction.UPDATED, actor, reason, changes });

        if (match && match.id !== row.duplicateOfId) await this.recordFlagged(tx, row, match.id, actor);
        else if (!match && row.possibleDuplicate) await this.recordCleared(tx, row, actor);
        return toReceivableResponse(updated, actor);
      }),
    );
  }

  async addDocument(id: string, dto: AddDocumentDto, actor: AuthUser, idem?: Idempotency) {
    return withLockedReceivable(this.prisma, id, async (tx, row) => {
      assertOwnerOrAdmin(actor, row);
      const open: ReceivableStatus[] = [ReceivableStatus.DRAFT, ReceivableStatus.SUBMITTED];
      if (!open.includes(row.status)) {
        throw new ConflictException(`Documents can only be added in DRAFT or SUBMITTED (current status ${row.status})`);
      }
      const doc = await tx.documentReference.create({
        data: { receivableId: id, type: dto.type, uri: dto.uri, sha256: dto.sha256, uploadedById: actor.id },
      });
      await this.audit.record(tx, {
        entity: ENTITY,
        entityId: id,
        action: AuditAction.DOCUMENT_ADDED,
        actor,
        reason: dto.reason,
        changes: { document: { old: null, new: { id: doc.id, type: doc.type, uri: doc.uri, sha256: doc.sha256 } } },
      });
      return doc;
    }, idem);
  }

  /** An ORIGINATOR always creates for itself (the body value is ignored, §3). An ADMIN must name the originator. */
  private async resolveOriginator(dto: CreateReceivableDto, actor: AuthUser): Promise<string> {
    if (actor.role === Role.ORIGINATOR) return actor.originatorId!; // the DB CHECK guarantees the link
    if (!dto.originatorId) throw validationError('originatorId', 'originatorId is required when an ADMIN creates a receivable');
    const exists = await this.prisma.originator.findUnique({ where: { id: dto.originatorId }, select: { id: true } });
    if (!exists) throw validationError('originatorId', 'No originator exists with this id');
    return dto.originatorId;
  }

  private async assertDebtorExists(client: Prisma.TransactionClient, debtorId: string): Promise<void> {
    const exists = await client.debtor.findUnique({ where: { id: debtorId }, select: { id: true } });
    if (!exists) throw validationError('debtorId', 'No debtor exists with this id');
  }

  private async assertNotHardDuplicate(tx: Prisma.TransactionClient, terms: Terms, excludeId?: string): Promise<void> {
    const key = {
      originatorId: terms.originatorId,
      debtorId: terms.debtorId,
      invoiceNumberNormalized: normalizeInvoiceNumber(terms.invoiceNumber),
    };
    const existing = await findHardDuplicate(tx, key, excludeId);
    if (existing) throw new HardDuplicateError(terms, existing.id);
  }

  /** The race case (§6): two writes passed the pre-check and the unique index stopped the second. */
  private async uniqueOrDuplicate<T>(terms: Terms, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (e) {
      if (isInvoiceKeyViolation(e)) throw new HardDuplicateError(terms);
      throw e;
    }
  }

  /** After the rollback: write DUPLICATE_REJECTED through the root client so it survives, then return 409 (§6). */
  private async rejectingDuplicates<T>(actor: AuthUser, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof HardDuplicateError)) throw e;
      const t = e.attempted;
      const existingId =
        e.existingId ??
        (
          await this.prisma.receivable.findUnique({
            where: {
              originatorId_debtorId_invoiceNumberNormalized: {
                originatorId: t.originatorId,
                debtorId: t.debtorId,
                invoiceNumberNormalized: normalizeInvoiceNumber(t.invoiceNumber),
              },
            },
            select: { id: true },
          })
        )?.id;
      if (existingId) {
        await this.audit.record(this.prisma, {
          entity: ENTITY,
          entityId: existingId,
          action: AuditAction.DUPLICATE_REJECTED,
          actor,
          reason: 'duplicate invoice',
          changes: {
            attempted: { invoiceNumber: t.invoiceNumber, debtorId: t.debtorId, amount: t.amount, issueDate: t.issueDate },
          },
        });
      }
      throw new ConflictException({ message: DUPLICATE_MESSAGE, details: [{ field: 'invoiceNumber', message: DUPLICATE_MESSAGE }] });
    }
  }

  private recordFlagged(tx: Prisma.TransactionClient, row: FlagState, matchId: string, actor: AuthUser) {
    return this.audit.record(tx, {
      entity: ENTITY,
      entityId: row.id,
      action: AuditAction.DUPLICATE_FLAGGED,
      actor,
      reason: "same debtor, amount and issue date as another originator's receivable",
      changes: {
        possibleDuplicate: { old: row.possibleDuplicate, new: true },
        duplicateOfId: { old: row.duplicateOfId, new: matchId },
      },
    });
  }

  private recordCleared(tx: Prisma.TransactionClient, row: FlagState, actor: AuthUser) {
    return this.audit.record(tx, {
      entity: ENTITY,
      entityId: row.id,
      action: AuditAction.DUPLICATE_CLEARED,
      actor,
      reason: "no longer matches another originator's receivable",
      changes: { possibleDuplicate: { old: true, new: false }, duplicateOfId: { old: row.duplicateOfId, new: null } },
    });
  }
}
