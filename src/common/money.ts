import { Prisma } from '@prisma/client';

/** §4: at most 16 digits before the point and 2 after, as a string. */
export const MONEY_PATTERN = /^\d{1,16}(\.\d{1,2})?$/;

/** 2-decimal ISO 4217 currencies the prototype accepts (§4). */
export const CURRENCIES = ['NGN', 'USD', 'EUR', 'GBP', 'KES', 'GHS', 'ZAR'] as const;

export const toDecimal = (v: string): Prisma.Decimal => new Prisma.Decimal(v);

/** Money always leaves the API as a 2-decimal string: "1500.50". */
export const toMoney = (d: Prisma.Decimal): string => d.toFixed(2);
