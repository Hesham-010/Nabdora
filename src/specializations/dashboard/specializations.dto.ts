import {
  IsBoolean,
  IsIn,
  IsInt,
  IsMilitaryTime,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IfSent, IsText } from '../../auth/contact.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { User } from '../../users/user.entity.js';
import {
  type ClinicSpecializationDetails,
  clinicSpecializationList,
} from '../services/clinic-specializations.service.js';
import { timeList } from '../services/doctor-schedule.service.js';
import type { WithImages } from '../services/specializations.service.js';
import type {
  Specialization,
  SpecializationTime,
} from '../specialization.entities.js';

export class AvailableSpecializationsDto extends ListQueryDto {
  @IsUUID()
  clinicId: string;

  @IsOptional()
  @IsIn(['name', '-name'])
  declare sort?: string;
}

export class ClinicSpecializationListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  isVisible?: boolean;

  @IsOptional()
  @IsIn(sortOptions(clinicSpecializationList.sort))
  declare sort?: string;
}

export class UpdateClinicSpecializationDto {
  /** Null shows the text of the specialization. */
  @IsOptional()
  @IsText(2000)
  descriptionAr?: string | null;

  @IsOptional()
  @IsText(2000)
  descriptionEn?: string | null;

  @IfSent()
  @IsBoolean()
  isVisible?: boolean;
}

export class AddClinicSpecializationDto extends UpdateClinicSpecializationDto {
  @IsUUID()
  clinicId: string;

  @IsUUID()
  specializationId: string;
}

export class SpecializationDoctorListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(['name', '-name'])
  declare sort?: string;
}

export class AddDoctorDto {
  @IsUUID()
  userId: string;
}

export class TimeListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  weekday?: number;

  @IsOptional()
  @IsIn(sortOptions(timeList.sort))
  declare sort?: string;
}

export class AddTimeDto {
  /** The place: the main clinic or a branch. */
  @IsUUID()
  clinicId: string;

  /** A doctor of the specialization. */
  @IsUUID()
  userId: string;

  /** 0 is Sunday. */
  @IsInt()
  @Min(0)
  @Max(6)
  weekday: number;

  @IsMilitaryTime()
  startsAt: string;

  /** Earlier than `startsAt` means the next day. */
  @IsMilitaryTime()
  endsAt: string;

  @IsInt()
  @Min(5)
  @Max(240)
  slotMinutes: number;
}

export class UpdateTimeDto {
  @IfSent()
  @IsInt()
  @Min(0)
  @Max(6)
  weekday?: number;

  @IfSent()
  @IsMilitaryTime()
  startsAt?: string;

  @IfSent()
  @IsMilitaryTime()
  endsAt?: string;

  @IfSent()
  @IsInt()
  @Min(5)
  @Max(240)
  slotMinutes?: number;
}

export const toSpecializationResponse = ({
  row,
  icon,
  image,
}: WithImages<Specialization>) => ({
  id: row.id,
  nameAr: row.nameAr,
  nameEn: row.nameEn,
  descriptionAr: row.descriptionAr,
  descriptionEn: row.descriptionEn,
  slug: row.slug,
  icon,
  image,
  color: row.color,
  moduleKey: row.moduleKey,
  disabledAt: row.disabledAt,
});

export const toClinicSpecializationResponse = ({
  row,
  icon,
  image,
}: ClinicSpecializationDetails) => ({
  id: row.id,
  clinicId: row.clinicId,
  descriptionAr: row.descriptionAr,
  descriptionEn: row.descriptionEn,
  isVisible: row.isVisible,
  createdAt: row.createdAt,
  specialization: toSpecializationResponse({
    row: row.specialization,
    icon,
    image,
  }),
});

export const toDoctorResponse = (user: User) => ({
  userId: user.id,
  clinicId: user.clinicId,
  nameAr: user.nameAr,
  nameEn: user.nameEn,
  disabledAt: user.disabledAt,
});

export const toTimeResponse = (time: SpecializationTime) => ({
  id: time.id,
  clinicId: time.clinicId,
  userId: time.userId,
  weekday: time.weekday,
  startsAt: time.startsAt.slice(0, 5),
  endsAt: time.endsAt.slice(0, 5),
  slotMinutes: time.slotMinutes,
});
