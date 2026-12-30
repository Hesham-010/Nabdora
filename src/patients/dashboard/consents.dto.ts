import { IsIn, IsUUID } from 'class-validator';
import { IfSent, IsDay, IsText } from '../../auth/contact.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { type ConsentText, signers } from '../patient.entities.js';
import type { ConsentRow } from '../services/patient-consents.service.js';
import { toStaffName } from './patients.dto.js';

/** The text fields beside the photo of the signed paper, in a form. */
export class AddConsentDto {
  /** The version on the paper. Left out, it is the current one. */
  @IfSent()
  @IsUUID()
  consentTextId?: string;

  /** Under 15, only the guardian signs. */
  @IsIn(signers)
  signedBy: (typeof signers)[number];

  @IsText(120)
  signerName: string;

  @IsDay()
  signedOn: string;
}

/** Ready to print, with the clinic's name in it. */
export const toPrintedText = (
  text: ConsentText,
  { nameAr, nameEn }: Clinic,
) => ({
  id: text.id,
  version: text.version,
  bodyAr: text.bodyAr.replaceAll('{clinic}', () => nameAr),
  bodyEn: text.bodyEn.replaceAll('{clinic}', () => nameEn ?? nameAr),
});

export const toConsentResponse = ({ consent, version, staff }: ConsentRow) => ({
  id: consent.id,
  version: version ?? null,
  signedBy: consent.signedBy,
  signerName: consent.signerName,
  signedOn: consent.signedOn,
  recordedBy: toStaffName(staff.get(consent.recordedBy)),
  createdAt: consent.createdAt,
  withdrawnAt: consent.withdrawnAt,
  withdrawnBy: toStaffName(staff.get(consent.withdrawnBy)),
});
