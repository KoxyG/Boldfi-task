import { VerificationOutcome } from '@prisma/client';
import { IsEnum } from 'class-validator';
import { OptionalReason, Text } from '../../common/validators/text';

export class AddVerificationDto {
  @IsEnum(VerificationOutcome)
  outcome!: VerificationOutcome;

  @Text(2000)
  findings!: string;

  @OptionalReason()
  reason?: string;
}
