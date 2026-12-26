import { applyDecorators } from '@nestjs/common';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { IsText } from '../../auth/contact.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import { closureList } from '../services/doctor-schedule.service.js';
import type { ClinicClosure } from '../specialization.entities.js';

/** A day without a time, such as 2026-12-26. */
const IsDay = () => applyDecorators(IsISO8601({ strict: true }), MaxLength(10));

export class ClosureListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  /** Leaves out the closures that ended before this day. */
  @IsOptional()
  @IsDay()
  from?: string;

  @IsOptional()
  @IsIn(sortOptions(closureList.sort))
  declare sort?: string;
}

export class AddClosureDto {
  /** The place: the main clinic or a branch. */
  @IsUUID()
  clinicId: string;

  /** Leave it out to close the whole place. */
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsDay()
  fromDate: string;

  @IsDay()
  toDate: string;

  @IsOptional()
  @IsText(200)
  reason?: string;
}

export const toClosureResponse = (closure: ClinicClosure) => ({
  id: closure.id,
  clinicId: closure.clinicId,
  userId: closure.userId ?? null,
  fromDate: closure.fromDate,
  toDate: closure.toDate,
  reason: closure.reason ?? null,
});
