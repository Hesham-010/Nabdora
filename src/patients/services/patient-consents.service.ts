import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { AppException } from '../../errors/app.exception.js';
import type { User } from '../../users/user.entity.js';
import { assertNotFuture, isYounger } from '../days.js';
import type {
  ConsentText,
  Patient,
  PatientConsent,
} from '../patient.entities.js';
import { PatientConsentsRepository } from '../patient-records.repositories.js';
import { ConsentTextsService } from './consent-texts.service.js';
import { PatientAccessService } from './patient-access.service.js';
import {
  type OpenedFile,
  PatientFilesService,
} from './patient-files.service.js';

/** Younger than this, only the guardian signs. */
const SIGNING_AGE = 15;

export interface ConsentRow {
  consent: PatientConsent;
  version: number | undefined;
  staff: Map<string | null, User>;
}

/** The patient's signed agreement that the clinic keeps their data. */
@Injectable()
export class PatientConsentsService {
  constructor(
    private readonly consents: PatientConsentsRepository,
    private readonly texts: ConsentTextsService,
    private readonly files: PatientFilesService,
    private readonly access: PatientAccessService,
  ) {}

  /** The current text, and the clinic whose name is printed in it. */
  async textFor(
    user: AuthUser,
  ): Promise<{ text: ConsentText; clinic: Clinic }> {
    const text = await this.texts.current();
    const { family, mainClinicId } = await this.access.scopeOf(user);
    return { text, clinic: family.find(({ id }) => id === mainClinicId)! };
  }

  async list(user: AuthUser, id: string): Promise<ConsentRow[]> {
    return this.rowsOf(await this.access.open(user, id));
  }

  /** `upload` is the photo of the signed paper. */
  async add(
    user: AuthUser,
    id: string,
    {
      consentTextId,
      ...data
    }: Pick<PatientConsent, 'signedBy' | 'signerName' | 'signedOn'> & {
      consentTextId?: string;
    },
    upload: Buffer | undefined,
  ): Promise<ConsentRow[]> {
    assertNotFuture(data.signedOn);
    const text = consentTextId
      ? await this.texts.get(consentTextId)
      : await this.texts.current();
    const patient = await this.files.store(
      user,
      id,
      // Not the text's version: the title is only for whoever reads the storage's records.
      { kind: 'consent', title: 'consent', takenOn: data.signedOn },
      upload,
      async (manager, file, patient) => {
        if (
          data.signedBy === 'patient' &&
          isYounger(patient.birthDate, SIGNING_AGE, data.signedOn)
        ) {
          throw new AppException(
            HttpStatus.BAD_REQUEST,
            'CONSENT_NEEDS_GUARDIAN',
          );
        }
        const consent = await this.consents.insertFor(manager, patient, {
          ...data,
          consentTextId: text.id,
          fileId: file.id,
          recordedBy: user.id,
        });
        return [patient, { action: 'consentAdded', targetId: consent.id }];
      },
    );
    return this.rowsOf(patient);
  }

  async openPaper(
    user: AuthUser,
    id: string,
    consentId: string,
  ): Promise<OpenedFile> {
    const patient = await this.access.open(user, id);
    const consent = await this.consents.findOneOf(patient, consentId);
    if (!consent) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    const file = await this.files.find(patient, consent.fileId);
    const opened = await this.files.read(file, false);
    await this.access.log(undefined, user, patient, {
      action: 'consentOpened',
      targetId: consentId,
    });
    return opened;
  }

  async withdraw(
    user: AuthUser,
    id: string,
    consentId: string,
  ): Promise<ConsentRow[]> {
    const patient = await this.access.change(
      user,
      id,
      async (manager, patient) => {
        const consent = await this.consents.findOneOf(
          patient,
          consentId,
          manager,
        );
        if (!consent) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
        if (consent.withdrawnAt) return [patient, null];
        await this.consents.updateOf(manager, patient, consentId, {
          withdrawnAt: new Date(),
          withdrawnBy: user.id,
        });
        return [patient, { action: 'consentWithdrawn', targetId: consentId }];
      },
    );
    return this.rowsOf(patient);
  }

  private async rowsOf(patient: Patient): Promise<ConsentRow[]> {
    const rows = await this.consents.findOf(patient, {
      signedOn: 'DESC',
      createdAt: 'DESC',
    });
    const versions = await this.texts.versionsOf(
      rows.map(({ consentTextId }) => consentTextId),
    );
    const staff = await this.access.staffOf(
      patient.mainClinicId,
      rows.flatMap(({ recordedBy, withdrawnBy }) => [recordedBy, withdrawnBy]),
    );
    return rows.map((consent) => ({
      consent,
      version: versions.get(consent.consentTextId),
      staff,
    }));
  }
}
