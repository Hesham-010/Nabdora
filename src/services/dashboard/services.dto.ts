import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { IfSent, IsText } from '../../auth/contact.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import { type PriceType, priceTypes } from '../clinic-service.entity.js';
import {
  type ServiceDetails,
  serviceList,
} from '../services/services.service.js';

export class ServiceListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  clinicSpecializationId?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  disabled?: boolean;

  @IsOptional()
  @IsIn(sortOptions(serviceList.sort))
  declare sort?: string;
}

class ServiceDetailsDto {
  @IsOptional()
  @IsText(120)
  nameEn?: string | null;

  @IsOptional()
  @IsText(2000)
  descriptionAr?: string | null;

  @IsOptional()
  @IsText(2000)
  descriptionEn?: string | null;

  /** In piasters, up to a million pounds. Null only with `after_exam`. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  price?: number | null;

  @IfSent()
  @IsBoolean()
  showPrice?: boolean;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(600)
  durationMinutes?: number | null;

  @IfSent()
  @IsBoolean()
  isVisible?: boolean;
}

export class CreateServiceDto extends ServiceDetailsDto {
  @IsUUID()
  clinicSpecializationId: string;

  @IsText(120)
  nameAr: string;

  @IsIn(priceTypes)
  priceType: PriceType;
}

export class UpdateServiceDto extends ServiceDetailsDto {
  @IfSent()
  @IsText(120)
  nameAr?: string;

  @IfSent()
  @IsIn(priceTypes)
  priceType?: PriceType;
}

export const toServiceResponse = ({ service, image }: ServiceDetails) => ({
  id: service.id,
  clinicId: service.clinicId,
  clinicSpecializationId: service.clinicSpecializationId,
  nameAr: service.nameAr,
  nameEn: service.nameEn,
  descriptionAr: service.descriptionAr,
  descriptionEn: service.descriptionEn,
  priceType: service.priceType,
  price: service.price,
  showPrice: service.showPrice,
  durationMinutes: service.durationMinutes,
  isVisible: service.isVisible,
  image,
  disabledAt: service.disabledAt,
  createdAt: service.createdAt,
  updatedAt: service.updatedAt,
});
