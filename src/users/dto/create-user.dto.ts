import { Role } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { toLowerTrim } from '../../auth/dto/login.dto';
import { MaxBytes } from '../../common/validators/max-bytes';

export class CreateUserDto {
  @Transform(toLowerTrim)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxBytes(72) // bcrypt only uses the first 72 bytes
  password!: string;

  @IsEnum(Role)
  role!: Role;

  /** The originator, debtor or financing partner this user belongs to. Required for every role except ADMIN. */
  @ValidateIf((o: CreateUserDto) => o.role !== Role.ADMIN || o.organisationId !== undefined)
  @IsUUID()
  organisationId?: string;
}
