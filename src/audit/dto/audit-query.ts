import { AuditAction, SecurityEventType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { toLowerTrim } from '../../auth/dto/login.dto';
import { PaginationQuery } from '../../common/dto/pagination.query';
import { IsDateTimeWithZone } from '../../common/validators/dates';

class TimeRangeQuery extends PaginationQuery {
  /** Inclusive, e.g. 2026-12-01T00:00:00Z. */
  @IsOptional()
  @IsDateTimeWithZone()
  from?: string;

  /** Exclusive, e.g. 2026-12-02T00:00:00Z. */
  @IsOptional()
  @IsDateTimeWithZone()
  to?: string;
}

export class AuditLogQuery extends TimeRangeQuery {
  /** e.g. Receivable, Originator, Debtor, User. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  entity?: string;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @IsEnum(AuditAction)
  action?: AuditAction;

  @IsOptional()
  @IsUUID()
  actorId?: string;
}

export class SecurityEventQuery extends TimeRangeQuery {
  @IsOptional()
  @IsEnum(SecurityEventType)
  type?: SecurityEventType;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @Transform(toLowerTrim)
  @IsEmail()
  email?: string;
}
