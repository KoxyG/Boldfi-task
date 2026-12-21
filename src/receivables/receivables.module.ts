import { Module } from '@nestjs/common';
import { DrrService } from './drr.service';
import { ReceivablesController } from './receivables.controller';
import { ReceivablesService } from './receivables.service';
import { TransitionsService } from './transitions.service';

@Module({ controllers: [ReceivablesController], providers: [ReceivablesService, TransitionsService, DrrService] })
export class ReceivablesModule {}
