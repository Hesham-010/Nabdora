import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  SessionService,
  type TokenPair,
  TokenService,
} from '@nestjs/authentication';
import { AppException } from '../../errors/app.exception.js';

export interface Device {
  id: string;
  userAgent: string | null;
  createdAt: Date;
  lastActiveAt: Date;
  current: boolean;
}

/**
 * One session per signed-in device, for users and patients alike. Its id is in
 * every access token (`sid`), so ending the session stops the device at once.
 */
@Injectable()
export class DeviceSessionsService {
  constructor(
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly storage: AuthenticationStorage,
  ) {}

  async start(userId: string, userAgent?: string): Promise<TokenPair> {
    const { session } = await this.sessions.create(userId, {
      metadata: { userAgent: userAgent?.slice(0, 300) ?? null },
    });
    return this.tokens.issue(userId, {
      method: 'password',
      claims: { sid: session.id },
    });
  }

  /** A refresh token works once. Reusing one signs that device out. */
  refresh(refreshToken: string | undefined): Promise<TokenPair> {
    return this.tokens.refresh(refreshToken ?? '', {
      claims: async (claims) => {
        const sid = String(claims.sid);
        if (!(await this.storage.sessions.getSession(sid))) {
          throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED');
        }
        await this.storage.sessions.touchSession(sid, new Date());
        return claims;
      },
    });
  }

  async signOut(refreshToken: string | undefined): Promise<void> {
    await this.tokens.revoke(refreshToken ?? '');
  }

  async list(userId: string, currentId: string): Promise<Device[]> {
    const sessions = await this.sessions.list(userId);
    return sessions
      .map(({ id, createdAt, lastActiveAt, metadata }) => ({
        id,
        userAgent: (metadata?.userAgent as string | null) ?? null,
        createdAt,
        lastActiveAt,
        current: id === currentId,
      }))
      .sort((a, b) => +b.lastActiveAt - +a.lastActiveAt);
  }

  async end(userId: string, sessionId: string): Promise<void> {
    if (!(await this.sessions.revoke(sessionId, { userId }))) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
  }

  /** Ends every other device. */
  endOthers(userId: string, currentId: string): Promise<void> {
    return this.sessions.revokeAll(userId, { except: currentId });
  }
}
