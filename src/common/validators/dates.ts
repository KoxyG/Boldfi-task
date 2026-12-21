import { buildMessage, ValidateBy, ValidationArguments, ValidationOptions } from 'class-validator';
import { isDateOnly } from '../dates';

export const IsDateOnly = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isDateOnly',
      validator: {
        validate: isDateOnly,
        defaultMessage: buildMessage((each) => `${each}$property must be a date in YYYY-MM-DD format`, options),
      },
    },
    options,
  );

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * An ISO 8601 date-time with an explicit Z or offset that JavaScript can parse (no week or ordinal
 * dates). The date part must be a real calendar date (V8 would roll 2026-02-31 over into March).
 */
export const isDateTimeWithZone = (v: unknown): v is string =>
  typeof v === 'string' && DATE_TIME.test(v) && isDateOnly(v.slice(0, 10)) && !Number.isNaN(Date.parse(v));

export const IsDateTimeWithZone = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isDateTimeWithZone',
      validator: {
        validate: isDateTimeWithZone,
        defaultMessage: buildMessage(
          (each) => `${each}$property must be an ISO 8601 date-time with Z or an offset, e.g. "2026-03-10T10:00:00Z"`,
          options,
        ),
      },
    },
    options,
  );

/**
 * This date must be on or after another date field in the same body. Skipped when either is
 * missing or invalid: their own rules report that, and PATCH checks the merged values in the service.
 */
export const IsOnOrAfter = (property: string, options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isOnOrAfter',
      constraints: [property],
      validator: {
        validate: (value: unknown, args?: ValidationArguments) => {
          const other = (args?.object as Record<string, unknown>)[property];
          return !isDateOnly(value) || !isDateOnly(other) || value >= other;
        },
        defaultMessage: buildMessage((each) => `${each}$property must be on or after ${property}`, options),
      },
    },
    options,
  );
