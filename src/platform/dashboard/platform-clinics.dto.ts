import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsPhoneNumber,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ToEmail, ToPhone, Trim } from '../../auth/contact.js';
import {
  type ClinicStatus,
  clinicStatuses,
  statusOf,
} from '../../clinics/clinic.entity.js';
import { IsClinicSlug } from '../../clinics/clinic-slug.js';
import { toClinicDetails } from '../../clinics/dashboard/clinics.dto.js';
import { clinicList } from '../../clinics/services/clinics.service.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type {
  ClinicRow,
  PlatformService,
} from '../services/platform.service.js';

export class ClinicListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(clinicStatuses)
  status?: ClinicStatus;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  selfRegistered?: boolean;

  @IsOptional()
  @IsIn(sortOptions(clinicList.sort))
  declare sort?: string;
}

export class CreateOwnerDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameAr: string;

  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  @ToPhone()
  @IsPhoneNumber()
  phone: string;

  @IsOptional()
  @ToEmail()
  @IsEmail()
  email?: string;
}

export class CreateClinicDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameAr: string;

  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  /** Without one the clinic has no page on the website yet. */
  @IsOptional()
  @IsClinicSlug()
  slug?: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => CreateOwnerDto)
  owner: CreateOwnerDto;
}

export class UpdateSlugDto {
  @ValidateIf((_, value: unknown) => value !== null)
  @IsClinicSlug()
  slug: string | null;
}

export const toClinicResponse = ({ clinic, branchesCount }: ClinicRow) => ({
  id: clinic.id,
  nameAr: clinic.nameAr,
  nameEn: clinic.nameEn ?? null,
  slug: clinic.slug ?? null,
  status: statusOf(clinic),
  selfRegistered: clinic.selfRegistered,
  branchesCount,
  disabledAt: clinic.disabledAt ?? null,
  createdAt: clinic.createdAt,
});

export const toClinicReview = ({
  logo,
  owners,
  ...row
}: Awaited<ReturnType<PlatformService['getClinic']>>) => ({
  ...toClinicDetails(row.clinic, logo),
  ...toClinicResponse(row),
  approvedAt: row.clinic.approvedAt,
  owners: owners.map((owner) => ({
    id: owner.id,
    nameAr: owner.nameAr,
    nameEn: owner.nameEn,
    phone: owner.phone,
    email: owner.email,
    emailVerified: owner.emailVerifiedAt !== null,
  })),
});
