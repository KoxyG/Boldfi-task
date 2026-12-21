import { Injectable } from '@nestjs/common';
import { AuditLog, Prisma, SecurityEvent } from '@prisma/client';
import { Page } from '../common/dto/pagination.query';
import { validationError } from '../common/pipes/validation.factory';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogQuery, SecurityEventQuery } from './dto/audit-query';

/** A reversed range would silently return nothing, which looks like "no activity": reject it instead. */
function assertRange(q: { from?: string; to?: string }): void {
  if (q.from && q.to && new Date(q.from) > new Date(q.to)) throw validationError('from', 'from must not be after to');
}

const createdBetween = (q: { from?: string; to?: string }): Prisma.DateTimeFilter | undefined =>
  q.from || q.to
    ? { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) }
    : undefined;

/** ADMIN reads of the append-only tables (§9). Newest first. */
@Injectable()
export class AuditReadService {
  constructor(private readonly prisma: PrismaService) {}

  async auditLogs(q: AuditLogQuery): Promise<Page<AuditLog>> {
    assertRange(q);
    const where: Prisma.AuditLogWhereInput = {
      entity: q.entity,
      entityId: q.entityId,
      action: q.action,
      actorId: q.actorId,
      createdAt: createdBetween(q),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total };
  }

  async securityEvents(q: SecurityEventQuery): Promise<Page<SecurityEvent>> {
    assertRange(q);
    const where: Prisma.SecurityEventWhereInput = {
      type: q.type,
      userId: q.userId,
      email: q.email,
      createdAt: createdBetween(q),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.securityEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.securityEvent.count({ where }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total };
  }
}
