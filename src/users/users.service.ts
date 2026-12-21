import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditAction, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuditService } from '../audit/audit.service';
import { AuthUser, toPublicUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';

type OrgLinks = { originatorId: string | null; debtorId: string | null; financingPartnerId: string | null };

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  async create(dto: CreateUserDto, actor: AuthUser) {
    const links = await this.resolveLinks(dto.role, dto.organisationId);
    const passwordHash = await bcrypt.hash(dto.password, this.config.getOrThrow<number>('BCRYPT_COST'));

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email: dto.email, passwordHash, role: dto.role, ...links } });
      await this.audit.record(tx, {
        entity: 'User',
        entityId: user.id,
        action: AuditAction.CREATED,
        actor,
        // Never the password or its hash.
        changes: {
          email: { old: null, new: user.email },
          role: { old: null, new: user.role },
          ...Object.fromEntries(
            Object.entries(links)
              .filter(([, v]) => v)
              .map(([k, v]) => [k, { old: null, new: v }]),
          ),
        },
      });
      return toPublicUser(user);
    });
  }

  /** Maps organisationId onto the one link column the role needs, after checking the organisation exists. */
  private async resolveLinks(role: Role, organisationId?: string): Promise<OrgLinks> {
    const none: OrgLinks = { originatorId: null, debtorId: null, financingPartnerId: null };
    const invalid = (message: string) =>
      new BadRequestException({ message: 'Validation failed', details: [{ field: 'organisationId', message }] });

    if (role === Role.ADMIN) {
      if (organisationId) throw invalid('ADMIN users are not linked to an organisation');
      return none;
    }
    const lookup = {
      [Role.ORIGINATOR]: () => this.prisma.originator.findUnique({ where: { id: organisationId } }),
      [Role.DEBTOR]: () => this.prisma.debtor.findUnique({ where: { id: organisationId } }),
      [Role.FINANCING_PARTNER]: () => this.prisma.financingPartner.findUnique({ where: { id: organisationId } }),
    }[role];
    if (!(await lookup())) throw invalid(`No ${role.toLowerCase().replace('_', ' ')} exists with this id`);

    const column = { ORIGINATOR: 'originatorId', DEBTOR: 'debtorId', FINANCING_PARTNER: 'financingPartnerId' } as const;
    return { ...none, [column[role]]: organisationId! };
  }
}
