import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import type { User } from '../../users/user.entity.js';
import { today } from '../../time/cairo-time.js';
import {
  isActive,
  type MedicalItem,
  type MedicalProfile,
  type MedicalSection,
  medicalSections,
  type Patient,
} from '../patient.entities.js';
import {
  MedicalItemsRepository,
  MedicalProfilesRepository,
} from '../patient-records.repositories.js';
import { PatientAccessService } from './patient-access.service.js';

/** `notAsked` is not `none`: a doctor who reads one as the other may do harm. */
export type SectionState = 'notAsked' | 'none' | 'hasItems';

export interface MedicalHistory {
  profile: MedicalProfile | null;
  sections: {
    section: MedicalSection;
    state: SectionState;
    items: MedicalItem[];
  }[];
  staff: Map<string | null, User>;
}

export type ProfileChanges = Partial<
  Pick<MedicalProfile, 'bloodType' | 'smoking' | 'isPregnant' | 'notes'>
> & {
  sections?: Partial<Record<MedicalSection, 'none' | 'notAsked'>>;
};

/** `items` are of this section. An ended item still shows that someone asked. */
export function stateOf(
  section: MedicalSection,
  items: MedicalItem[],
  noneSections: MedicalSection[],
): SectionState {
  if (items.some(isActive)) return 'hasItems';
  if (noneSections.includes(section)) return 'none';
  return items.some(({ voidedAt }) => !voidedAt) ? 'hasItems' : 'notAsked';
}

@Injectable()
export class MedicalHistoryService {
  constructor(
    private readonly profiles: MedicalProfilesRepository,
    private readonly items: MedicalItemsRepository,
    private readonly access: PatientAccessService,
  ) {}

  async open(user: AuthUser, id: string): Promise<MedicalHistory> {
    return this.historyOf(
      await this.access.open(user, id, { action: 'historyOpened' }),
    );
  }

  /** The caller checks that whoever asks may see the patient, and logs it. */
  async historyOf(patient: Patient): Promise<MedicalHistory> {
    const [profile, items] = await Promise.all([
      this.profiles.findOneFor(patient),
      this.items.findOf(patient, { createdAt: 'ASC', id: 'ASC' }),
    ]);
    return {
      profile,
      sections: medicalSections.map((section) => {
        const own = items.filter((item) => item.section === section);
        return {
          section,
          state: stateOf(section, own, profile?.noneSections ?? []),
          items: own,
        };
      }),
      staff: await this.access.staffOf(
        patient.mainClinicId,
        items.flatMap((item) => [item.createdBy, item.endedBy, item.voidedBy]),
      ),
    };
  }

  async update(
    user: AuthUser,
    id: string,
    { sections = {}, ...data }: ProfileChanges,
  ): Promise<MedicalHistory> {
    const patient = await this.access.change(
      user,
      id,
      async (manager, patient) => {
        const changed = Object.entries(sections).filter(
          ([, state]) => state !== undefined,
        ) as [MedicalSection, 'none' | 'notAsked'][];
        const fields = [
          ...Object.entries(data)
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key),
          ...changed.map(([section]) => `sections.${section}`),
        ];
        if (fields.length === 0) return [patient, null];

        const items = await this.items.findOf(patient, {}, manager);
        if (
          changed.some(([section]) =>
            items.some((item) => item.section === section && isActive(item)),
          )
        ) {
          throw new AppException(HttpStatus.CONFLICT, 'SECTION_HAS_ITEMS');
        }
        const profile = await this.profiles.findOneFor(patient, manager);
        const none = new Set(profile?.noneSections);
        for (const [section, state] of changed) {
          if (state === 'none') none.add(section);
          else none.delete(section);
        }
        await this.profiles.save(manager, patient, {
          ...data,
          noneSections: [...none],
          ...(data.isPregnant !== undefined && {
            pregnancyConfirmedOn: data.isPregnant === null ? null : today(),
          }),
        });
        return [patient, { action: 'historyUpdated', fields }];
      },
    );
    return this.historyOf(patient);
  }

  async addItem(
    user: AuthUser,
    id: string,
    data: Pick<MedicalItem, 'section' | 'name'> &
      Partial<Pick<MedicalItem, 'note' | 'year' | 'isImportant'>>,
  ): Promise<MedicalHistory> {
    if (data.year && data.year > Number(today().slice(0, 4))) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'DATE_IN_FUTURE');
    }
    const patient = await this.access.change(
      user,
      id,
      async (manager, patient) => {
        const item = await this.items.insertFor(manager, patient, {
          ...data,
          createdBy: user.id,
        });
        const profile = await this.profiles.findOneFor(patient, manager);
        if (profile?.noneSections.includes(data.section)) {
          await this.profiles.save(manager, patient, {
            noneSections: profile.noneSections.filter(
              (section) => section !== data.section,
            ),
          });
        }
        return [patient, { action: 'itemAdded', targetId: item.id }];
      },
    );
    return this.historyOf(patient);
  }

  /** `end` is for a medicine that stopped, `void` for something written by mistake. Both keep who wrote it. */
  async closeItem(
    user: AuthUser,
    id: string,
    itemId: string,
    how: 'end' | 'void',
  ): Promise<MedicalHistory> {
    const patient = await this.access.change(
      user,
      id,
      async (manager, patient) => {
        const item = await this.items.findOneOf(patient, itemId, manager);
        if (!item) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
        if (item.voidedAt || (how === 'end' && item.endedAt)) {
          throw new AppException(HttpStatus.CONFLICT, 'ITEM_ALREADY_CLOSED');
        }
        await this.items.updateOf(
          manager,
          patient,
          itemId,
          how === 'end'
            ? { endedAt: new Date(), endedBy: user.id }
            : { voidedAt: new Date(), voidedBy: user.id },
        );
        return [
          patient,
          {
            action: how === 'end' ? 'itemEnded' : 'itemVoided',
            targetId: itemId,
          },
        ];
      },
    );
    return this.historyOf(patient);
  }
}
