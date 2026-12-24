import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  AuthenticationStorage,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import { UsersService } from '../../users/services/users.service.js';
import type { AuthUser } from '../principals.js';
import { liveSessionId } from './live-session.js';

/** Dashboard sign-in: the token is valid, its session is alive and the user is still allowed in. */
@Injectable()
export class UserAuthStrategy extends JwtBearerProvider<AuthUser> {
  constructor(
    private readonly users: UsersService,
    private readonly storage: AuthenticationStorage,
    registry: AuthenticationRegistry,
  ) {
    super({ realm: 'dashboard' });
    registry.registerProvider(this, { order: 0 });
  }

  protected async validate(claims: JwtClaims): Promise<AuthUser | null> {
    const sessionId = await liveSessionId(this.storage, claims);
    return sessionId === null
      ? null
      : this.users.loadAuthUser(claims.sub!, sessionId);
  }
}
