import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
  type RefreshTokenRecord,
  type RefreshTokenStore,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { DataSource, IsNull, LessThan, LessThanOrEqual } from 'typeorm';
import {
  EmailTokenEntity,
  type Json,
  RefreshTokenEntity,
  SessionEntity,
} from './auth.entities.js';

/**
 * Keeps sign-in state in PostgreSQL for `@nestjs/authentication`, after the
 * TypeORM store in its documentation. A method that decides whether something
 * works once is a single conditional statement, never a read and then a write.
 */
@Injectable()
export class AuthStore
  implements SessionStore, RefreshTokenStore, EmailTokenStore
{
  /** Pending email links kept: anyone can create them. */
  protected readonly maxPending: number = 100_000;

  constructor(
    private readonly dataSource: DataSource,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({
      sessions: this,
      refreshTokens: this,
      emailTokens: this,
    });
  }

  private get manager() {
    return this.dataSource.manager;
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const row = await this.manager.findOneBy(SessionEntity, { id });
    return row ? withoutNulls(row) : undefined;
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.manager.insert(SessionEntity, {
      ...record,
      mfa: record.mfa ?? null,
      metadata: (record.metadata ?? null) as Record<string, Json> | null,
    });
    await this.manager.delete(SessionEntity, {
      expiresAt: LessThanOrEqual(record.createdAt),
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.manager.update(
      SessionEntity,
      { id, lastActiveAt: LessThan(lastActiveAt) },
      { lastActiveAt },
    );
  }

  async deleteSession(id: string): Promise<boolean> {
    const { affected } = await this.manager.delete(SessionEntity, { id });
    return affected === 1;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.manager.findBy(SessionEntity, { userId });
    return rows.map(withoutNulls);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.manager.delete(SessionEntity, { userId });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const row = await this.manager.findOneBy(RefreshTokenEntity, { id });
    if (!row) return undefined;
    const { revoked: _, ...token } = row;
    return withoutNulls(token);
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.manager.insert(RefreshTokenEntity, {
      ...record,
      usedAt: record.usedAt ?? null,
      claims: (record.claims ?? null) as Record<string, Json> | null,
    });
    // Rows are locked in id order here and below, or two statements could deadlock.
    await this.manager.query(
      `DELETE FROM refresh_tokens WHERE id IN (
         SELECT id FROM refresh_tokens WHERE family_expires_at <= $1 ORDER BY id FOR UPDATE)`,
      [record.createdAt],
    );
  }

  async markRefreshTokenUsed(id: string, usedAt: Date): Promise<boolean> {
    const { affected } = await this.manager.update(
      RefreshTokenEntity,
      { id, usedAt: IsNull() },
      { usedAt },
    );
    return affected === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    // A family is revoked on sign-out or when a stolen token is reused, so its
    // session ends too: the access token already issued stops at once.
    await this.manager.query(
      `DELETE FROM sessions WHERE id IN (
         SELECT claims ->> 'sid' FROM refresh_tokens WHERE family_id = $1)`,
      [familyId],
    );
    await this.revokeRefreshTokens('family_id', familyId);
  }

  isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return this.manager.existsBy(RefreshTokenEntity, {
      familyId,
      revoked: true,
    });
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.revokeRefreshTokens('user_id', userId);
  }

  private async revokeRefreshTokens(
    column: 'family_id' | 'user_id',
    value: string,
  ): Promise<void> {
    await this.manager.query(
      `UPDATE refresh_tokens SET revoked = true WHERE id IN (
         SELECT id FROM refresh_tokens WHERE ${column} = $1 ORDER BY id FOR UPDATE)`,
      [value],
    );
  }

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.manager.insert(EmailTokenEntity, {
      ...record,
      fingerprint: record.fingerprint ?? null,
    });
    await this.manager.delete(EmailTokenEntity, {
      expiresAt: LessThanOrEqual(record.createdAt),
    });
    const [cutoff] = await this.manager.find(EmailTokenEntity, {
      order: { expiresAt: 'DESC' },
      skip: this.maxPending,
      take: 1,
    });
    if (cutoff) {
      await this.manager.delete(EmailTokenEntity, {
        expiresAt: LessThanOrEqual(cutoff.expiresAt),
      });
    }
  }

  async consumeEmailToken(
    id: string,
    purpose: EmailTokenPurpose,
  ): Promise<EmailTokenRecord | undefined> {
    const { raw } = await this.manager
      .createQueryBuilder()
      .delete()
      .from(EmailTokenEntity)
      .where({ id, purpose })
      .returning('*')
      .execute();
    const [row] = raw as Record<string, unknown>[];
    if (!row) return undefined;
    // RETURNING gives database column names.
    const { columns } = this.dataSource.getMetadata(EmailTokenEntity);
    return withoutNulls(
      Object.fromEntries(
        columns.map((c) => [c.propertyName, row[c.databaseName]]),
      ) as unknown as EmailTokenEntity,
    );
  }

  async deleteUserEmailTokens(
    userId: string,
    purpose: EmailTokenPurpose,
  ): Promise<void> {
    await this.manager.delete(EmailTokenEntity, { userId, purpose });
  }
}

type WithoutNulls<T> = {
  [K in keyof T as null extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as null extends T[K] ? K : never]?: Exclude<T[K], null>;
};

/** The package's records leave empty fields out. */
const withoutNulls = <T extends object>(row: T) =>
  Object.fromEntries(
    Object.entries(row).filter(([, value]) => value !== null),
  ) as WithoutNulls<T>;
