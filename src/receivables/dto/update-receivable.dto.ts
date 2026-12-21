import { Transform } from 'class-transformer';
import { IsIn, IsUUID, Matches } from 'class-validator';
import { CURRENCIES } from '../../common/money';
import { IsDateOnly, IsOnOrAfter } from '../../common/validators/dates';
import { IsPositiveMoney } from '../../common/validators/money';
import { IfSent, OptionalReason, Text, upperTrim } from '../../common/validators/text';
import { HAS_ALPHANUMERIC, INVOICE_NUMBER_MESSAGE } from './create-receivable.dto';

/** DRAFT only. The originator cannot be changed. */
export class UpdateReceivableDto {
  @IfSent()
  @IsUUID()
  debtorId?: string;

  @IfSent()
  @Text(64)
  @Matches(HAS_ALPHANUMERIC, { message: INVOICE_NUMBER_MESSAGE })
  invoiceNumber?: string;

  @IfSent()
  @IsPositiveMoney()
  amount?: string;

  @IfSent()
  @Transform(upperTrim)
  @IsIn(CURRENCIES)
  currency?: string;

  @IfSent()
  @IsDateOnly()
  issueDate?: string;

  @IfSent()
  @IsDateOnly()
  @IsOnOrAfter('issueDate')
  dueDate?: string;

  @OptionalReason()
  reason?: string;
}
