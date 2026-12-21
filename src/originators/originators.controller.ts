import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser, Roles } from '../auth/decorators';
import { PaginationQuery } from '../common/dto/pagination.query';
import { CreatePartyDto, UpdatePartyDto } from '../parties/party.dto';
import { OriginatorsService } from './originators.service';

@ApiTags('originators')
@ApiBearerAuth()
@Controller('originators')
export class OriginatorsController {
  constructor(private readonly originators: OriginatorsService) {}

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreatePartyDto, @CurrentUser() actor: AuthUser) {
    return this.originators.create(dto, actor);
  }

  @Roles(Role.ADMIN)
  @Get()
  list(@Query() query: PaginationQuery) {
    return this.originators.list(query);
  }

  /** ADMIN, or the originator itself. */
  @Roles(Role.ADMIN, Role.ORIGINATOR)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.originators.get(id, actor);
  }

  /** ADMIN: any field. The originator itself: contact fields only. */
  @Roles(Role.ADMIN, Role.ORIGINATOR)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePartyDto, @CurrentUser() actor: AuthUser) {
    return this.originators.update(id, dto, actor);
  }
}
