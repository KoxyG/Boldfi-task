import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { SecurityEventService } from './security-event.service';

@Global()
@Module({ providers: [AuditService, SecurityEventService], exports: [AuditService, SecurityEventService] })
export class AuditModule {}
