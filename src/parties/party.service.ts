import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuditAction, Originator, Prisma, Role, SecurityEventType } from '@prisma/client';
import { AuditService, fieldChanges, FieldChanges } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth-user';
import { Page, PaginationQuery } from '../common/dto/pagination.query';
import { SecurityException } from '../common/exceptions/security.exception';
import { PrismaService } from '../prisma/prisma.service';
import { CONTACT_FIELDS, CreatePartyDto, UpdatePartyDto } from './party.dto';

/** The value is also the table name (used in the row-lock query below). */
export type PartyKind = 'originator' | 'debtor';

/** Originator and Debtor have identical columns, so one row type serves both. */
export type Party = Originator;

const definedFields = (dto: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));

/** CRUD shared by originators and debtors. Subclasses decide who may read and who may update (design §9). */
export abstract class PartyService {
  protected readonly entity: 'Originator' | 'Debtor';

  protected constructor(
    protected readonly prisma: PrismaService,
    protected readonly audit: AuditService,
    private readonly kind: PartyKind,
  ) {
    this.entity = kind === 'originator' ? 'Originator' : 'Debtor';
  }

  protected abstract canRead(actor: AuthUser, id: string): boolean;
  protected abstract canUpdate(actor: AuthUser, id: string): boolean;

  async create(dto: CreatePartyDto, actor: AuthUser): Promise<Party> {
    const data = definedFields(dto) as unknown as Prisma.OriginatorCreateInput;
    return this.mapDuplicate(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await this.table(tx).create({ data });
        await this.audit.record(tx, {
          entity: this.entity,
          entityId: row.id,
          action: AuditAction.CREATED,
          actor,
          changes: fieldChanges({}, data),
        });
        return row;
      }),
    );
  }

  async list(q: PaginationQuery): Promise<Page<Party>> {
    const table = this.table(this.prisma);
    const [items, total] = await this.prisma.$transaction([
      table.findMany({ orderBy: [{ companyName: 'asc' }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      table.count(),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total };
  }

  async get(id: string, actor: AuthUser): Promise<Party> {
    this.assertAccess(this.canRead(actor, id), id);
    const row = await this.table(this.prisma).findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`${this.entity} not found`);
    return row;
  }

  async update(id: string, dto: UpdatePartyDto, actor: AuthUser): Promise<Party> {
    this.assertAccess(this.canUpdate(actor, id), id);
    const patch = definedFields(dto);

    return this.mapDuplicate(() =>
      this.prisma.$transaction(async (tx) => {
        // Lock the row so the audit row's old values are the ones this update replaces.
        // Prisma.raw is safe here: `kind` is one of two fixed table names, never user input.
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM ${Prisma.raw(this.kind)} WHERE id = ${id}::uuid FOR UPDATE`;
        if (locked.length === 0) throw new NotFoundException(`${this.entity} not found`);

        const before = await this.table(tx).findUniqueOrThrow({ where: { id } });
        const changes = fieldChanges(before, patch);
        this.assertContactOnly(changes, actor, id); // only fields whose value really changes
        if (Object.keys(changes).length === 0) return before; // nothing changed: no write, no audit row

        const data = Object.fromEntries(Object.entries(changes).map(([k, c]) => [k, c.new]));
        const after = await this.table(tx).update({ where: { id }, data });
        await this.audit.record(tx, { entity: this.entity, entityId: id, action: AuditAction.UPDATED, actor, changes });
        return after;
      }),
    );
  }

  private table(client: Prisma.TransactionClient): Prisma.OriginatorDelegate {
    // Same columns, so the debtor delegate is used through the originator delegate's type.
    return (this.kind === 'originator' ? client.originator : client.debtor) as unknown as Prisma.OriginatorDelegate;
  }

  private assertAccess(allowed: boolean, id: string): void {
    if (!allowed) {
      throw new SecurityException(SecurityEventType.ACCESS_DENIED, 403, `You cannot access this ${this.kind}`, {
        details: { entity: this.entity, entityId: id },
      });
    }
  }

  private assertContactOnly(changes: FieldChanges, actor: AuthUser, id: string): void {
    if (actor.role === Role.ADMIN) return;
    const blocked = Object.keys(changes).filter((k) => !CONTACT_FIELDS.includes(k));
    if (blocked.length > 0) {
      throw new SecurityException(SecurityEventType.ACCESS_DENIED, 403, 'Only contact fields can be changed', {
        details: { entity: this.entity, entityId: id, fields: blocked },
      });
    }
  }

  /** The only unique key besides the id is (registrationNumber, country). */
  private async mapDuplicate<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const message = `An ${this.kind} with this registration number already exists in this country`;
        throw new ConflictException({ message, details: [{ field: 'registrationNumber', message }] });
      }
      throw e;
    }
  }
}
