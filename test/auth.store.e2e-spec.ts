import { AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { DataSource } from 'typeorm';
import {
  EmailTokenEntity,
  RefreshTokenEntity,
  SessionEntity,
} from '../src/auth/auth.entities.js';
import { AuthStore } from '../src/auth/auth.store.js';

class CappedStore extends AuthStore {
  protected override readonly maxPending = 3;
}

/** The rules of `@nestjs/authentication` for a store, races included, in a database of its own. */
describe('AuthStore', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    const admin = await new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
    }).initialize();
    await admin.query('CREATE SCHEMA store_contract');
    for (const table of ['sessions', 'refresh_tokens', 'email_tokens']) {
      await admin.query(
        `CREATE TABLE store_contract.${table} (LIKE public.${table} INCLUDING ALL)`,
      );
    }
    await admin.destroy();
    dataSource = await new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      extra: { options: '-c search_path=store_contract' },
      entities: [SessionEntity, RefreshTokenEntity, EmailTokenEntity],
      poolSize: 10,
    }).initialize();
  });
  afterAll(() => dataSource.destroy());

  const emptyStore = async () => {
    await dataSource.query('TRUNCATE sessions, refresh_tokens, email_tokens');
    const store = new CappedStore(dataSource, new AuthenticationStorage());
    return { sessions: store, refreshTokens: store, emailTokens: store };
  };

  for (const { name, run } of authenticationStoreContract(emptyStore, {
    contracts: ['sessions', 'refreshTokens', 'emailTokens'],
    concurrent: true,
    maxPending: 3,
  })) {
    it(name, run);
  }
});
