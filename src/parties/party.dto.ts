import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsISO31661Alpha2, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { toLowerTrim } from '../auth/dto/login.dto';
import { IfSent, Text, upperTrim } from '../common/validators/text';

const E164 = /^\+[1-9]\d{6,14}$/;

// One definition per field, shared by the create and update DTOs.
const RegistrationNumber = () => applyDecorators(Transform(upperTrim), IsString(), IsNotEmpty(), MaxLength(50));
const Country = () =>
  applyDecorators(Transform(upperTrim), IsISO31661Alpha2({ message: 'country must be an ISO 3166-1 alpha-2 code, e.g. NG' }));
const ContactEmail = () => applyDecorators(Transform(toLowerTrim), IsEmail(), MaxLength(254));
const Phone = () => Matches(E164, { message: 'contactPhone must be in E.164 format, e.g. +2348012345678' });

export class CreatePartyDto {
  @Text(200)
  companyName!: string;

  /** Stored trimmed and upper-cased, so "rc-1" and "RC-1" are the same company. */
  @RegistrationNumber()
  registrationNumber!: string;

  /** ISO 3166-1 alpha-2, e.g. NG. */
  @Country()
  country!: string;

  @Text(200)
  contactName!: string;

  @ContactEmail()
  contactEmail!: string;

  /** E.164, e.g. +2348012345678. */
  @IsOptional()
  @Phone()
  contactPhone?: string;
}

/** ADMIN may change every field; an owner only CONTACT_FIELDS (enforced in PartyService). */
export class UpdatePartyDto {
  @IfSent()
  @Text(200)
  companyName?: string;

  @IfSent()
  @RegistrationNumber()
  registrationNumber?: string;

  @IfSent()
  @Country()
  country?: string;

  @IfSent()
  @Text(200)
  contactName?: string;

  @IfSent()
  @ContactEmail()
  contactEmail?: string;

  /** null clears the phone number. */
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Phone()
  contactPhone?: string | null;
}

export const CONTACT_FIELDS: readonly string[] = ['contactName', 'contactEmail', 'contactPhone'];
