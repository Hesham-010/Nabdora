import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { IfSent, IsText } from '../../auth/contact.js';
import type { User } from '../../users/user.entity.js';
import {
  bloodTypes,
  type MedicalItem,
  type MedicalSection,
  medicalSections,
  smokingStates,
} from '../patient.entities.js';
import type { MedicalHistory } from '../services/medical-history.service.js';
import { toStaffName } from './patients.dto.js';

const IsAnswer = () => IsIn(['none', 'notAsked']);

/** For a section without items: whether someone asked. */
class SectionAnswersDto implements Partial<
  Record<MedicalSection, 'none' | 'notAsked'>
> {
  @IfSent()
  @IsAnswer()
  allergy?: 'none' | 'notAsked';

  @IfSent()
  @IsAnswer()
  chronic?: 'none' | 'notAsked';

  @IfSent()
  @IsAnswer()
  medication?: 'none' | 'notAsked';

  @IfSent()
  @IsAnswer()
  surgery?: 'none' | 'notAsked';

  @IfSent()
  @IsAnswer()
  family?: 'none' | 'notAsked';
}

/** Null clears a field. */
export class UpdateMedicalHistoryDto {
  @IsOptional()
  @IsIn(bloodTypes)
  bloodType?: (typeof bloodTypes)[number] | null;

  @IsOptional()
  @IsIn(smokingStates)
  smoking?: (typeof smokingStates)[number] | null;

  /** The server writes today beside it: an old answer is not to be trusted. */
  @IsOptional()
  @IsBoolean()
  isPregnant?: boolean | null;

  @IsOptional()
  @IsText(4000)
  notes?: string | null;

  @IfSent()
  @IsObject()
  @ValidateNested()
  @Type(() => SectionAnswersDto)
  sections?: SectionAnswersDto;
}

export class AddMedicalItemDto {
  @IsIn(medicalSections)
  section: MedicalSection;

  @IsText(200)
  name: string;

  @IsOptional()
  @IsText(1000)
  note?: string | null;

  /** Such as the year of a surgery. */
  @IsOptional()
  @IsInt()
  @Min(1900)
  year?: number | null;

  /** Shows it at the top of the patient's file. */
  @IfSent()
  @IsBoolean()
  isImportant?: boolean;
}

const toItem = (item: MedicalItem, staff: Map<string | null, User>) => ({
  id: item.id,
  name: item.name,
  note: item.note,
  year: item.year,
  isImportant: item.isImportant,
  createdAt: item.createdAt,
  createdBy: toStaffName(staff.get(item.createdBy)),
  endedAt: item.endedAt,
  endedBy: toStaffName(staff.get(item.endedBy)),
  voidedAt: item.voidedAt,
  voidedBy: toStaffName(staff.get(item.voidedBy)),
});

export const toMedicalHistory = ({
  profile,
  sections,
  staff,
}: MedicalHistory) => ({
  bloodType: profile?.bloodType ?? null,
  smoking: profile?.smoking ?? null,
  isPregnant: profile?.isPregnant ?? null,
  pregnancyConfirmedOn: profile?.pregnancyConfirmedOn ?? null,
  notes: profile?.notes ?? null,
  sections: sections.map(({ section, state, items }) => ({
    section,
    state,
    items: items.map((item) => toItem(item, staff)),
  })),
});
