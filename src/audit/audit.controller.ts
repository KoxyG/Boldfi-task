import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../auth/decorators';
import { AuditReadService } from './audit-read.service';
import { AuditLogQuery, SecurityEventQuery } from './dto/audit-query';

@ApiTags('audit')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller()
export class AuditController {
  constructor(private readonly reads: AuditReadService) {}

  /** The audit trail (§7), filtered and paginated, newest first. */
  @Get('audit-logs')
  auditLogs(@Query() query: AuditLogQuery) {
    return this.reads.auditLogs(query);
  }

  /** Every 401/403 (§7), filtered and paginated, newest first. */
  @Get('security-events')
  securityEvents(@Query() query: SecurityEventQuery) {
    return this.reads.securityEvents(query);
  }
}
