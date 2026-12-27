import {
  IsEmail,
  IsOptional,
  IsPhoneNumber,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsText, ToEmail, ToPhone } from '../../auth/contact.js';
import { IsClinicSlug } from '../../clinics/clinic-slug.js';

/** Flat, so the limit of attempts finds the email. */
export class RegisterClinicDto {
  @IsText(120)
  clinicNameAr: string;

  @IsOptional()
  @IsText(120)
  clinicNameEn?: string;

  /** The link of its page. Only the super admin changes it later. */
  @IsClinicSlug()
  slug: string;

  /** Of the owner. */
  @IsText(120)
  nameAr: string;

  @IsOptional()
  @IsText(120)
  nameEn?: string;

  @ToPhone()
  @IsPhoneNumber()
  phone: string;

  @ToEmail()
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password: string;
}
