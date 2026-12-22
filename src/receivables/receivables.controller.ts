import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { ANY_ROLE, CurrentUser, Roles } from '../auth/decorators';
import { ApiIdempotencyKey, Idempotency, IdempotencyHeader } from '../idempotency/idempotency';
import { AddDocumentDto } from './dto/add-document.dto';
import { AddVerificationDto } from './dto/add-verification.dto';
import { CreateReceivableDto } from './dto/create-receivable.dto';
import { ListReceivablesQuery } from './dto/list-receivables.query';
import { TransitionDto } from './dto/transition.dto';
import { UpdateReceivableDto } from './dto/update-receivable.dto';
import { DrrService } from './drr.service';
import { ReceivablesService } from './receivables.service';
import { TransitionsService } from './transitions.service';

@ApiTags('receivables')
@ApiBearerAuth()
@Controller('receivables')
export class ReceivablesController {
  constructor(
    private readonly receivables: ReceivablesService,
    private readonly transitions: TransitionsService,
    private readonly drrService: DrrService,
  ) {}

  /** ORIGINATOR: for itself (originatorId is ignored). ADMIN: originatorId is required. */
  @Roles(Role.ORIGINATOR, Role.ADMIN)
  @Post()
  @ApiIdempotencyKey()
  create(@Body() dto: CreateReceivableDto, @CurrentUser() actor: AuthUser, @IdempotencyHeader() idem?: Idempotency) {
    return this.receivables.create(dto, actor, idem);
  }

  /** Only the receivables the caller may see (§3), newest first. */
  @Roles(...ANY_ROLE)
  @Get()
  list(@Query() query: ListReceivablesQuery, @CurrentUser() actor: AuthUser) {
    return this.receivables.list(query, actor);
  }

  @Roles(...ANY_ROLE)
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.receivables.get(id, actor);
  }

  /** The Digital Receivable Record (§8). DEBTOR has no access; others per §3. */
  @Roles(Role.ORIGINATOR, Role.FINANCING_PARTNER, Role.ADMIN)
  @Get(':id/drr')
  drr(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.drrService.build(id, actor);
  }

  /** Owning ORIGINATOR or ADMIN, in DRAFT only. */
  @Roles(Role.ORIGINATOR, Role.ADMIN)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReceivableDto, @CurrentUser() actor: AuthUser) {
    return this.receivables.update(id, dto, actor);
  }

  /** Owning ORIGINATOR or ADMIN, in DRAFT or SUBMITTED only. */
  @Roles(Role.ORIGINATOR, Role.ADMIN)
  @Post(':id/documents')
  @ApiIdempotencyKey()
  addDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddDocumentDto,
    @CurrentUser() actor: AuthUser,
    @IdempotencyHeader() idem?: Idempotency,
  ) {
    return this.receivables.addDocument(id, dto, actor, idem);
  }

  /** ADMIN, while UNDER_VERIFICATION only. */
  @Roles(Role.ADMIN)
  @Post(':id/verifications')
  @ApiIdempotencyKey()
  addVerification(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddVerificationDto,
    @CurrentUser() actor: AuthUser,
    @IdempotencyHeader() idem?: Idempotency,
  ) {
    return this.transitions.addVerification(id, dto, actor, idem);
  }

  /** Moves the receivable to toStatus (§5) and returns it. */
  @Roles(Role.ORIGINATOR, Role.FINANCING_PARTNER, Role.ADMIN)
  @Post(':id/transitions')
  @HttpCode(200)
  @ApiIdempotencyKey()
  transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionDto,
    @CurrentUser() actor: AuthUser,
    @IdempotencyHeader() idem?: Idempotency,
  ) {
    return this.transitions.transition(id, dto, actor, idem);
  }
}
