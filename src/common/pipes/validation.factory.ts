import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';

export interface FieldError {
  field: string;
  message: string;
}

/** Nested errors become dotted paths, e.g. `financing.advanceAmount`. */
export function flattenValidationErrors(errors: ValidationError[], parent = ''): FieldError[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const own = Object.values(e.constraints ?? {}).map((message) => ({ field, message }));
    return [...own, ...flattenValidationErrors(e.children ?? [], field)];
  });
}

/** A 400 for one field, in the pipe's shape, for checks that need the database or the stored row. */
export const validationError = (field: string, message: string) =>
  new BadRequestException({ message: 'Validation failed', details: [{ field, message }] });

/**
 * whitelist strips unknown fields: that is how §3's "ignored" ownership fields work for non-admins.
 * transform turns payloads into DTO instances so @Transform and nested @Type run.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    transform: true,
    exceptionFactory: (errors) =>
      new BadRequestException({ message: 'Validation failed', details: flattenValidationErrors(errors) }),
  });
}
