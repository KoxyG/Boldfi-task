import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser, Roles } from '../auth/decorators';
import { PaginationQuery } from '../common/dto/pagination.query';
import { CreatePartyDto, UpdatePartyDto } from '../parties/party.dto';
import { DebtorsService } from './debtors.service';

@ApiTags('debtors')
@ApiBearerAuth()
@Controller('debtors')
export class DebtorsController {
  constructor(private readonly debtors: DebtorsService) {}

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreatePartyDto, @CurrentUser() actor: AuthUser) {
    return this.debtors.create(dto, actor);
  }

  /** ORIGINATOR needs the list to pick a debtor for an invoice. */
  @Roles(Role.ADMIN, Role.ORIGINATOR)
  @Get()
  list(@Query() query: PaginationQuery) {
    return this.debtors.list(query);
  }

  /** ADMIN, any ORIGINATOR, or the debtor itself. */
  @Roles(Role.ADMIN, Role.ORIGINATOR, Role.DEBTOR)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.debtors.get(id, actor);
  }

  /** ADMIN: any field. The debtor itself: contact fields only. */
  @Roles(Role.ADMIN, Role.DEBTOR)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePartyDto, @CurrentUser() actor: AuthUser) {
    return this.debtors.update(id, dto, actor);
  }
}
