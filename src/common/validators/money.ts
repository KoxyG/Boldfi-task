import { buildMessage, ValidateBy, ValidationOptions } from 'class-validator';
import { MONEY_PATTERN, toDecimal } from '../money';

export const isPositiveMoney = (v: unknown): boolean =>
  typeof v === 'string' && MONEY_PATTERN.test(v) && toDecimal(v).gt(0);

/** A decimal string such as "1500.00", greater than 0. JSON numbers are rejected. */
export const IsPositiveMoney = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isPositiveMoney',
      validator: {
        validate: isPositiveMoney,
        defaultMessage: buildMessage(
          (each) => `${each}$property must be a decimal string greater than 0 with at most 2 decimal places, e.g. "1500.00"`,
          options,
        ),
      },
    },
    options,
  );
