import { IsIn, IsOptional } from 'class-validator';
import { IsText } from '../../auth/contact.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { ConsentText } from '../../patients/patient.entities.js';
import { consentTextList } from '../../patients/services/consent-texts.service.js';

export class ConsentTextListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(sortOptions(consentTextList.sort))
  declare sort?: string;
}

/** `{clinic}` in a text is printed as the clinic's name. */
export class AddConsentTextDto {
  @IsText(20_000)
  bodyAr: string;

  @IsText(20_000)
  bodyEn: string;
}

export const toConsentTextResponse = (text: ConsentText) => ({
  id: text.id,
  version: text.version,
  bodyAr: text.bodyAr,
  bodyEn: text.bodyEn,
  createdAt: text.createdAt,
});
