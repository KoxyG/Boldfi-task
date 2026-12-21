import { Module } from '@nestjs/common';
import { OriginatorsController } from './originators.controller';
import { OriginatorsService } from './originators.service';

@Module({ controllers: [OriginatorsController], providers: [OriginatorsService], exports: [OriginatorsService] })
export class OriginatorsModule {}
