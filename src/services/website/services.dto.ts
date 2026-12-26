import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { Lang } from '../../i18n/messages.js';
import { localize } from '../../i18n/translate.js';
import {
  type ServiceDetails,
  websiteServiceList,
} from '../services/services.service.js';

export class WebsiteServiceListDto extends ListQueryDto {
  @IsUUID()
  clinicId: string;

  /** The `id` of one in `GET /website/specializations`. */
  @IsOptional()
  @IsUUID()
  clinicSpecializationId?: string;

  @IsOptional()
  @IsIn(sortOptions(websiteServiceList.sort))
  declare sort?: string;
}

export const toWebsiteService = (
  { service, image }: ServiceDetails,
  lang: Lang,
) => ({
  id: service.id,
  clinicSpecializationId: service.clinicSpecializationId,
  name: localize(lang, service.nameAr, service.nameEn),
  description: localize(lang, service.descriptionAr, service.descriptionEn),
  image,
  durationMinutes: service.durationMinutes,
  // A price the clinic hides never leaves the server.
  priceType: service.showPrice ? service.priceType : 'hidden',
  price: service.showPrice ? service.price : null,
});
