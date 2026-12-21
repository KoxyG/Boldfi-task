import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { SecurityEventType } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { SecurityException } from '../common/exceptions/security.exception';
import { durationToSeconds } from '../config/duration';
import { PrismaService } from '../prisma/prisma.service';
import { JwtClaims, orgIdOf, toPublicUser } from './auth-user';

@Injectable()
export class AuthService implements OnModuleInit {
  /** Compared against when the email is unknown, so timing does not reveal which emails exist. */
  private dummyHash = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await bcrypt.hash('not-a-real-password', this.config.getOrThrow<number>('BCRYPT_COST'));
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? this.dummyHash);
    if (!user || !passwordOk || !user.isActive) {
      throw new SecurityException(SecurityEventType.LOGIN_FAILED, 401, 'Invalid email or password', { email });
    }
    const claims: JwtClaims = { sub: user.id, role: user.role, orgId: orgIdOf(user) };
    return {
      accessToken: await this.jwt.signAsync(claims),
      tokenType: 'Bearer' as const,
      expiresIn: durationToSeconds(this.config.getOrThrow<string>('JWT_EXPIRES_IN')),
      user: toPublicUser(user),
    };
  }

  async me(userId: string) {
    return toPublicUser(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }
}
