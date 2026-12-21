import { DocumentType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsUrl, Matches, MaxLength } from 'class-validator';
import { toLowerTrim } from '../../auth/dto/login.dto';
import { OptionalReason } from '../../common/validators/text';

export class AddDocumentDto {
  @IsEnum(DocumentType)
  type!: DocumentType;

  /** Where the file lives (https:// or s3://), without credentials. The file itself is not uploaded here. */
  @IsUrl({ protocols: ['https', 's3'], require_protocol: true, require_tld: false, disallow_auth: true })
  @MaxLength(2048)
  uri!: string;

  /** SHA-256 of the file as 64 hex characters. Supplied by the client and not checked (§13). */
  @Transform(toLowerTrim)
  @Matches(/^[0-9a-f]{64}$/, { message: 'sha256 must be 64 hexadecimal characters' })
  sha256!: string;

  @OptionalReason()
  reason?: string;
}
