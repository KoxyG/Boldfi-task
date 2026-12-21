import { buildMessage, ValidateBy, ValidationOptions } from 'class-validator';

/** Limits UTF-8 byte length (bcrypt ignores everything after the first 72 bytes). */
export function MaxBytes(max: number, options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'maxBytes',
      constraints: [max],
      validator: {
        validate: (value: unknown) => typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= max,
        defaultMessage: buildMessage((each) => `${each}$property must be at most $constraint1 bytes`, options),
      },
    },
    options,
  );
}
