import { ReceivableStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsEnum,
  IsIn,
  IsObject,
  IsOptional,
  IsUUID,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CURRENCIES } from '../../common/money';
import { IsDateTimeWithZone } from '../../common/validators/dates';
import { IsPositiveMoney } from '../../common/validators/money';
import { Text, upperTrim } from '../../common/validators/text';

const FEE_RATE = /^(0(\.\d{1,4})?|1(\.0{1,4})?)$/;

export class FinancingPayload {
  /** ADMIN only: the partner providing the financing. A partner's own id comes from the token and this is ignored. */
  @IsOptional()
  @IsUUID()
  financingPartnerId?: string;

  /** Must not exceed the invoice amount. */
  @IsPositiveMoney()
  advanceAmount!: string;

  /** A fraction from 0 to 1 with at most 4 decimals, e.g. "0.025" = 2.5%, flat for the term. */
  @Matches(FEE_RATE, { message: 'feeRate must be a decimal string from 0 to 1 with at most 4 decimal places, e.g. "0.025"' })
  feeRate!: string;

  /** Must equal the invoice currency. */
  @Transform(upperTrim)
  @IsIn(CURRENCIES)
  currency!: string;

  @Text(100)
  reference!: string;
}

export class SettlementPayload {
  /** Must equal the invoice amount. */
  @IsPositiveMoney()
  amountPaid!: string;

  /** Must equal the invoice currency. */
  @Transform(upperTrim)
  @IsIn(CURRENCIES)
  currency!: string;

  /** ISO 8601 date-time with Z or an offset; not in the future and not before the invoice issue date. */
  @IsDateTimeWithZone()
  paidAt!: string;

  @Text(100)
  payerReference!: string;
}

export class RecoveryPayload {
  @Text(100)
  action!: string;

  @Text(2000)
  notes!: string;
}

export class TransitionDto {
  @IsEnum(ReceivableStatus)
  toStatus!: ReceivableStatus;

  /**
   * Why the move is made. Required, and stored on the audit row. Visible to the receivable's
   * originator and partners in the DRR, so do not mention other parties or their receivables.
   */
  @Text(500)
  reason!: string;

  /** Required when toStatus is FINANCED. */
  @ValidateIf((o: TransitionDto) => o.toStatus === ReceivableStatus.FINANCED)
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => FinancingPayload)
  financing?: FinancingPayload;

  /** Required when toStatus is SETTLED. */
  @ValidateIf((o: TransitionDto) => o.toStatus === ReceivableStatus.SETTLED)
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SettlementPayload)
  settlement?: SettlementPayload;

  /** Required when toStatus is UNDER_RECOVERY. */
  @ValidateIf((o: TransitionDto) => o.toStatus === ReceivableStatus.UNDER_RECOVERY)
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => RecoveryPayload)
  recovery?: RecoveryPayload;

  /** Must be true to approve a receivable flagged as a possible duplicate. */
  @IsOptional()
  @IsBoolean()
  acknowledgeDuplicate?: boolean;
}
