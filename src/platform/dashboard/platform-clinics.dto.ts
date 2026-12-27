import { Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsPhoneNumber,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ToEmail, ToPhone, Trim } from '../../auth/contact.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { clinicList } from '../../clinics/services/clinics.service.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';

export class ClinicListDto extends ListQueryDto {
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

  @IsDefined()
  @ValidateNested()
  @Type(() => CreateOwnerDto)
  owner: CreateOwnerDto;
}

export const toClinicResponse = (clinic: Clinic) => ({
  id: clinic.id,
  nameAr: clinic.nameAr,
  nameEn: clinic.nameEn ?? null,
  disabledAt: clinic.disabledAt ?? null,
  createdAt: clinic.createdAt,
});
