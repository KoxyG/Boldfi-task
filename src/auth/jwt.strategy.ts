import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { SecurityEventType } from '@prisma/client';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { SecurityException } from '../common/exceptions/security.exception';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, JwtClaims, toAuthUser } from './auth-user';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      algorithms: ['HS256'],
      ignoreExpiration: false,
    });
  }

  /** Re-reads the user so a deactivated or deleted user's token stops working immediately. */
  async validate(claims: JwtClaims): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || !user.isActive) {
      throw new SecurityException(SecurityEventType.TOKEN_INVALID, 401, 'Invalid or expired token');
    }
    return toAuthUser(user);
  }
}
