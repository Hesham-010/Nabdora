import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { ListQueryDto } from '../../database/list-query.dto.js';
import type { Lang } from '../../i18n/messages.js';
import { localize } from '../../i18n/translate.js';
import type {
  ClinicSpecializationDetails,
  SpecializationPage,
} from '../services/clinic-specializations.service.js';

export class WebsiteClinicDto {
  @IsUUID()
  clinicId: string;
}

export class WebsiteSpecializationListDto extends ListQueryDto {
  @IsUUID()
  clinicId: string;

  @IsOptional()
  @IsIn(['name', '-name'])
  declare sort?: string;
}

/** The clinic's own description comes first, in either language. */
export const toWebsiteSpecialization = (
  { row, icon, image }: ClinicSpecializationDetails,
  lang: Lang,
) => ({
  id: row.id,
  slug: row.specialization.slug,
  name: localize(lang, row.specialization.nameAr, row.specialization.nameEn),
  description:
    localize(lang, row.descriptionAr, row.descriptionEn) ??
    localize(
      lang,
      row.specialization.descriptionAr,
      row.specialization.descriptionEn,
    ),
  icon,
  image,
  color: row.specialization.color,
});

export const toWebsiteSpecializationPage = (
  { details, places, doctors }: SpecializationPage,
  lang: Lang,
) => ({
  ...toWebsiteSpecialization(details, lang),
  places: places.map(({ id, nameAr, nameEn }) => ({
    id,
    name: localize(lang, nameAr, nameEn),
  })),
  doctors: doctors.map(({ doctor, times }) => ({
    id: doctor.id,
    name: localize(lang, doctor.nameAr, doctor.nameEn),
    times: times.map((time) => ({
      placeId: time.clinicId,
      weekday: time.weekday,
      startsAt: time.startsAt.slice(0, 5),
      endsAt: time.endsAt.slice(0, 5),
      slotMinutes: time.slotMinutes,
    })),
  })),
});
