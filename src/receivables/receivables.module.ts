import { Module } from '@nestjs/common';
import { ReceivablesController } from './receivables.controller';
import { ReceivablesService } from './receivables.service';
import { TransitionsService } from './transitions.service';

@Module({ controllers: [ReceivablesController], providers: [ReceivablesService, TransitionsService] })
export class ReceivablesModule {}
