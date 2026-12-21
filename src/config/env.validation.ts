import { plainToInstance, Type } from 'class-transformer';
import { IsIn, IsInt, IsString, Matches, Max, Min, MinLength, validateSync } from 'class-validator';

export class EnvironmentVariables {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: string = 'development';

  @Type(() => Number) @IsInt() @Min(1) @Max(65535)
  PORT: number = 3000;

  @Matches(/^postgres(ql)?:\/\//, { message: 'must be a postgresql:// URL' })
  DATABASE_URL!: string;

  @IsString() @MinLength(32)
  JWT_SECRET!: string;

  @Matches(/^\d+[smhd]$/, { message: 'must look like 900s, 15m, 1h' })
  JWT_EXPIRES_IN: string = '900s';

  @Type(() => Number) @IsInt() @Min(10) @Max(15)
  BCRYPT_COST: number = 12;

  @Type(() => Number) @IsInt() @Min(1)
  LOGIN_THROTTLE_LIMIT: number = 5;

  @Type(() => Number) @IsInt() @Min(1000)
  LOGIN_THROTTLE_TTL_MS: number = 60000;

  @Type(() => Number) @IsInt() @Min(1)
  LOGIN_ACCOUNT_THROTTLE_LIMIT: number = 20;

  @Type(() => Number) @IsInt() @Min(1000)
  LOGIN_ACCOUNT_THROTTLE_TTL_MS: number = 900000; // 15 minutes

  @Type(() => Number) @IsInt() @Min(1)
  LOGIN_IP_THROTTLE_LIMIT: number = 30;

  @Type(() => Number) @IsInt() @Min(1000)
  LOGIN_IP_THROTTLE_TTL_MS: number = 60000;

  /** Express "trust proxy": false (default), a hop count such as 1, or a comma-separated list of trusted subnets. */
  @Matches(/^(false|true|\d+|[\d./:a-fA-F, ]+)$/, { message: 'must be false, true, a hop count, or subnets' })
  TRUST_PROXY: string = 'false';

  @IsString() @MinLength(1)
  CORS_ORIGINS: string = 'http://localhost:3000';
}

/** Used by ConfigModule: throws (and so stops startup) on any missing or invalid variable. */
export function validateEnv(raw: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, raw, { enableImplicitConversion: true });
  const errors = validateSync(env, { whitelist: false });
  if (errors.length > 0) {
    const lines = errors.map((e) => `  - ${e.property}: ${Object.values(e.constraints ?? {}).join('; ')}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return env;
}
