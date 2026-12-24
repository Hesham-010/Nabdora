import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  AuthenticationStorage,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import { PatientAccountsService } from '../../patient-accounts/services/patient-accounts.service.js';
import type { AuthPatient } from '../principals.js';
import { liveSessionId } from './live-session.js';

/** Website sign-in. Patients are never found by `UserAuthStrategy`, so their token opens no dashboard route. */
@Injectable()
export class PatientAuthStrategy extends JwtBearerProvider<AuthPatient> {
  constructor(
    private readonly patients: PatientAccountsService,
    private readonly storage: AuthenticationStorage,
    registry: AuthenticationRegistry,
  ) {
    super({ realm: 'website' });
    registry.registerProvider(this, { order: 1 });
  }

  protected async validate(claims: JwtClaims): Promise<AuthPatient | null> {
    const sessionId = await liveSessionId(this.storage, claims);
    return sessionId === null
      ? null
      : this.patients.loadAuthPatient(claims.sub!, sessionId);
  }
}
