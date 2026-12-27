import { applyDecorators } from '@nestjs/common';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsPhoneNumber,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { IfSent, IsText, ToEmail, ToPhone, Trim } from '../../auth/contact.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { ImageResponse } from '../../files/services/files.service.js';
import type { MessageKey } from '../../i18n/messages.js';
import { type Clinic, statusOf } from '../clinic.entity.js';
import { branchList } from '../services/clinics.service.js';

/** An https address on one of these sites only. */
const IsLinkTo = (...hosts: RegExp[]) =>
  applyDecorators(
    IsOptional(),
    Trim(),
    MaxLength(500),
    IsUrl({
      protocols: ['https'],
      require_protocol: true,
      disallow_auth: true,
      host_whitelist: hosts,
    }),
  );

/** What a main clinic and a branch both have. Null clears a field. */
class PlaceDetailsDto {
  @IsOptional()
  @IsText(120)
  nameEn?: string | null;

  /** A landline or a short number too, such as 19123. */
  @IsOptional()
  @ToPhone()
  @Matches(/^\+?\d{3,15}$/, {
    message: 'validation.isPhoneNumber' satisfies MessageKey,
  })
  phone?: string | null;

  @IsOptional()
  @ToPhone()
  @IsPhoneNumber()
  whatsapp?: string | null;

  @IsOptional()
  @ToEmail()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsText(300)
  addressEn?: string | null;

  @IsLinkTo(
    /^(www\.|maps\.)?google\.com(\.[a-z]{2})?$/,
    /^maps\.app\.goo\.gl$/,
    /^goo\.gl$/,
  )
  mapUrl?: string | null;
}

export class UpdateClinicDto extends PlaceDetailsDto {
  @IfSent()
  @IsText(120)
  nameAr?: string;

  @IsOptional()
  @IsText(300)
  addressAr?: string | null;

  @IsOptional()
  @IsText(2000)
  aboutAr?: string | null;

  @IsOptional()
  @IsText(2000)
  aboutEn?: string | null;

  @IsLinkTo(/(^|\.)facebook\.com$/, /^fb\.com$/)
  facebookUrl?: string | null;

  @IsLinkTo(/(^|\.)instagram\.com$/)
  instagramUrl?: string | null;

  @IsLinkTo(/(^|\.)tiktok\.com$/)
  tiktokUrl?: string | null;

  /** False hides the clinic's page on the website. */
  @IfSent()
  @IsBoolean()
  isPublished?: boolean;
}

export class BranchListDto extends ListQueryDto {
  /** A main clinic, for the super admin. */
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  disabled?: boolean;

  @IsOptional()
  @IsIn(sortOptions(branchList.sort))
  declare sort?: string;
}

export class CreateBranchDto extends PlaceDetailsDto {
  /** The main clinic. */
  @IsUUID()
  clinicId: string;

  @IsText(120)
  nameAr: string;

  @IsText(300)
  addressAr: string;
}

export class UpdateBranchDto extends PlaceDetailsDto {
  @IfSent()
  @IsText(120)
  nameAr?: string;

  @IfSent()
  @IsText(300)
  addressAr?: string;
}

export class ImageOrderDto {
  /** Every photo of the place, the cover first. */
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  imageIds: string[];
}

const toPlaceResponse = (clinic: Clinic) => ({
  id: clinic.id,
  nameAr: clinic.nameAr,
  nameEn: clinic.nameEn,
  phone: clinic.phone,
  whatsapp: clinic.whatsapp,
  email: clinic.email,
  addressAr: clinic.addressAr,
  addressEn: clinic.addressEn,
  mapUrl: clinic.mapUrl,
  disabledAt: clinic.disabledAt,
  createdAt: clinic.createdAt,
});

export const toBranchResponse = (branch: Clinic) => ({
  ...toPlaceResponse(branch),
  clinicId: branch.parentId,
});

export const toClinicDetails = (
  clinic: Clinic,
  logo: ImageResponse | null,
) => ({
  ...toPlaceResponse(clinic),
  aboutAr: clinic.aboutAr,
  aboutEn: clinic.aboutEn,
  facebookUrl: clinic.facebookUrl,
  instagramUrl: clinic.instagramUrl,
  tiktokUrl: clinic.tiktokUrl,
  logo,
  slug: clinic.slug,
  isPublished: clinic.isPublished,
  status: statusOf(clinic),
});
