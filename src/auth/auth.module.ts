import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ThrottlerModule } from '@nestjs/throttler';
import { durationToSeconds } from '../config/duration';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { loginAccountKey } from './login-throttler.guard';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { algorithm: 'HS256', expiresIn: durationToSeconds(config.getOrThrow<string>('JWT_EXPIRES_IN')) },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    // Only LoginThrottlerGuard uses this, and it is applied to POST /auth/login only.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          // One client hammering one account.
          { name: 'login', ttl: config.getOrThrow<number>('LOGIN_THROTTLE_TTL_MS'), limit: config.getOrThrow<number>('LOGIN_THROTTLE_LIMIT') },
          // One account guessed from many IPs (distributed brute force).
          {
            name: 'login-account',
            ttl: config.getOrThrow<number>('LOGIN_ACCOUNT_THROTTLE_TTL_MS'),
            limit: config.getOrThrow<number>('LOGIN_ACCOUNT_THROTTLE_LIMIT'),
            getTracker: (req) => loginAccountKey((req.body as { email?: unknown } | undefined)?.email),
          },
          // Many accounts tried from one IP (credential stuffing).
          {
            name: 'login-ip',
            ttl: config.getOrThrow<number>('LOGIN_IP_THROTTLE_TTL_MS'),
            limit: config.getOrThrow<number>('LOGIN_IP_THROTTLE_LIMIT'),
            getTracker: (req) => String(req.ip ?? 'unknown'),
          },
        ],
        errorMessage: 'Too many login attempts. Try again later.',
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
})
export class AuthModule {}
