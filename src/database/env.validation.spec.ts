import { validateEnv } from './env.validation.js';

const auth = { JWT_SECRET: 'x'.repeat(32), WEBSITE_URL: 'http://localhost' };

describe('validateEnv', () => {
  it('accepts a postgres URL', () => {
    expect(() => validateEnv({ ...auth, DATABASE_URL: 'postgres://u:p@h:5432/d' })).not.toThrow();
  });

  it('rejects a non-postgres URL', () => {
    expect(() => validateEnv({ ...auth, DATABASE_URL: 'mysql://h/d' })).toThrow('DATABASE_URL');
  });

  it('falls back to host, name and password when there is no URL', () => {
    expect(() => validateEnv({ ...auth, DATABASE_HOST: 'h', DATABASE_NAME: 'd', DATABASE_PASSWORD: 'p' })).not.toThrow();
  });

  it('names every missing fallback variable', () => {
    expect(() => validateEnv({ ...auth, DATABASE_HOST: 'h' })).toThrow('DATABASE_NAME, DATABASE_PASSWORD');
  });

  it('requires what sign-in needs', () => {
    const db = { DATABASE_URL: 'postgres://u:p@h:5432/d' };
    expect(() => validateEnv({ ...db, ...auth, JWT_SECRET: 'short' })).toThrow('JWT_SECRET');
    expect(() => validateEnv({ ...db, ...auth, WEBSITE_URL: undefined })).toThrow('WEBSITE_URL');
    expect(() => validateEnv({ ...db, ...auth, NODE_ENV: 'production' })).toThrow('SMTP_URL');
  });
});
