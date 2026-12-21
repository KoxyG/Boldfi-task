import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { CURRENCIES } from '../../common/money';
import { IsDateOnly, IsOnOrAfter } from '../../common/validators/dates';
import { IsPositiveMoney } from '../../common/validators/money';
import { OptionalReason, Text, upperTrim } from '../../common/validators/text';

export const HAS_ALPHANUMERIC = /[A-Za-z0-9]/;
export const INVOICE_NUMBER_MESSAGE = 'invoiceNumber must contain at least one letter or digit';

export class CreateReceivableDto {
  /** ADMIN only: the originator the invoice belongs to. For an ORIGINATOR it comes from the token and this is ignored. */
  @IsOptional()
  @IsUUID()
  originatorId?: string;

  @IsUUID()
  debtorId!: string;

  @Text(64)
  @Matches(HAS_ALPHANUMERIC, { message: INVOICE_NUMBER_MESSAGE })
  invoiceNumber!: string;

  /** Decimal string, e.g. "1500.00". */
  @IsPositiveMoney()
  amount!: string;

  @Transform(upperTrim)
  @IsIn(CURRENCIES)
  currency!: string;

  /** YYYY-MM-DD. */
  @IsDateOnly()
  issueDate!: string;

  /** YYYY-MM-DD, on or after issueDate. */
  @IsDateOnly()
  @IsOnOrAfter('issueDate')
  dueDate!: string;

  @OptionalReason()
  reason?: string;
}
