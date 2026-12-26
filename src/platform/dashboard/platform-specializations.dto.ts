import { applyDecorators } from '@nestjs/common';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  Matches,
  MaxLength,
} from 'class-validator';
import { IfSent, IsText } from '../../auth/contact.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { MessageKey } from '../../i18n/messages.js';
import { toSpecializationResponse } from '../../specializations/dashboard/specializations.dto.js';
import {
  type SpecializationDetails,
  specializationList,
} from '../../specializations/services/specializations.service.js';
import {
  type SpecialtyModule,
  specialtyModules,
} from '../../specializations/specialization.entities.js';

const IsSlug = () =>
  applyDecorators(
    Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
      message: 'SLUG_INVALID' satisfies MessageKey,
    }),
    MaxLength(60),
  );

export class SpecializationListDto extends ListQueryDto {
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  disabled?: boolean;

  @IsOptional()
  @IsIn(sortOptions(specializationList.sort))
  declare sort?: string;
}

class SpecializationTextsDto {
  @IsOptional()
  @IsText(80)
  nameEn?: string | null;

  @IsOptional()
  @IsText(2000)
  descriptionAr?: string | null;

  @IsOptional()
  @IsText(2000)
  descriptionEn?: string | null;

  @IsOptional()
  @Matches(/^#[0-9a-f]{6}$/i, {
    message: 'COLOR_INVALID' satisfies MessageKey,
  })
  color?: string | null;

  /** The screens made for it. Null means the general ones. */
  @IsOptional()
  @IsIn(specialtyModules)
  moduleKey?: SpecialtyModule | null;
}

export class CreateSpecializationDto extends SpecializationTextsDto {
  @IsText(80)
  nameAr: string;

  /** Its name in the website's links. Changing it breaks the old links. */
  @IsSlug()
  slug: string;
}

export class UpdateSpecializationDto extends SpecializationTextsDto {
  @IfSent()
  @IsText(80)
  nameAr?: string;

  @IfSent()
  @IsSlug()
  slug?: string;
}

export const toPlatformSpecializationResponse = (
  details: SpecializationDetails,
) => ({
  ...toSpecializationResponse(details),
  clinicsCount: details.clinicsCount,
  createdAt: details.row.createdAt,
  updatedAt: details.row.updatedAt,
});
