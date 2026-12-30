import type { Lang } from '../../i18n/messages.js';
import { localize } from '../../i18n/translate.js';
import type { MedicalItem, PatientFile } from '../patient.entities.js';
import type { MedicalHistory } from '../services/medical-history.service.js';
import type { MyFile } from '../services/my-files.service.js';

const toNamed = (
  lang: Lang,
  { id, nameAr, nameEn }: { id: string; nameAr: string; nameEn: string | null },
) => ({ id, name: localize(lang, nameAr, nameEn) });

/** No notes of the staff, and no phones of the doctors. */
export const toMyFile = (
  { patient, clinic, place, doctors }: MyFile,
  lang: Lang,
) => ({
  id: patient.id,
  fileNumber: patient.fileNumber,
  name: patient.name,
  gender: patient.gender,
  birthDate: patient.birthDate,
  isBirthDateEstimated: patient.isBirthDateEstimated,
  clinic: toNamed(lang, clinic),
  branch: toNamed(lang, place),
  doctors: doctors.map((doctor) => toNamed(lang, doctor)),
});

const toItem = (item: MedicalItem) => ({
  id: item.id,
  name: item.name,
  note: item.note,
  year: item.year,
  createdAt: item.createdAt,
  endedAt: item.endedAt,
});

/** Without what was written by mistake. */
export const toMyHistory = ({ profile, sections }: MedicalHistory) => ({
  bloodType: profile?.bloodType ?? null,
  smoking: profile?.smoking ?? null,
  isPregnant: profile?.isPregnant ?? null,
  pregnancyConfirmedOn: profile?.pregnancyConfirmedOn ?? null,
  notes: profile?.notes ?? null,
  sections: sections.map(({ section, state, items }) => ({
    section,
    state,
    items: items.filter(({ voidedAt }) => !voidedAt).map(toItem),
  })),
});

export const toMyDocument = (file: PatientFile) => ({
  id: file.id,
  kind: file.kind,
  title: file.title,
  takenOn: file.takenOn,
  mimeType: file.mimeType,
  hasPreview: Boolean(file.previewStorageKey),
  createdAt: file.createdAt,
});
