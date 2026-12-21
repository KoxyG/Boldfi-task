import { Global, Module } from '@nestjs/common';
import { AuditReadService } from './audit-read.service';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { SecurityEventService } from './security-event.service';

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService, SecurityEventService, AuditReadService],
  exports: [AuditService, SecurityEventService],
})
export class AuditModule {}
