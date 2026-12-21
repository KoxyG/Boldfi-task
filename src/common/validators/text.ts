import { applyDecorators } from '@nestjs/common';
import { Transform, TransformFnParams } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export const trim = ({ value }: TransformFnParams) => (typeof value === 'string' ? value.trim() : value);
export const upperTrim = ({ value }: TransformFnParams) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/** Required, trimmed, non-empty text. */
export const Text = (max: number) => applyDecorators(Transform(trim), IsString(), IsNotEmpty(), MaxLength(max));

/** On PATCH: the field may be left out, but if it is sent it must be valid (so null is rejected). */
export const IfSent = () => ValidateIf((_o: object, value: unknown) => value !== undefined);

/**
 * Optional free-text reason stored on the audit row. It is visible to the receivable's parties in
 * the DRR, so callers must not mention other parties in it (design §13).
 */
export const OptionalReason = () => applyDecorators(IsOptional(), Transform(trim), IsString(), MaxLength(500));
