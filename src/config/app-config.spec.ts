import 'reflect-metadata';
import { generateKeyPairSync } from 'node:crypto';
import { readConfig } from './app-config.js';

const url = { DATABASE_URL: 'postgres://u:p@h:5432/d' };
const required = {
  ...url,
  JWT_SECRET: 'x'.repeat(32),
  WEBSITE_URL: 'http://localhost:3001/',
  REDIS_URL: 'redis://localhost:6379',
  RABBITMQ_URL: 'amqp://localhost:5672',
};

describe('readConfig', () => {
  it('fills the defaults and keeps only known settings', () => {
    const config = readConfig({ ...required, PORT: '', Path: '/bin' });
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      TRUST_PROXY: 0,
      CORS_ORIGINS: [],
      WEBSITE_URL: 'http://localhost:3001',
      DATABASE_SSL: false,
      DATABASE_POOL_MAX: 10,
    });
    expect(config).not.toHaveProperty('Path');
  });

  it('converts texts to their types', () => {
    expect(
      readConfig({
        ...required,
        PORT: '8080',
        TRUST_PROXY: '1',
        CORS_ORIGINS: 'http://localhost:3001, https://a.com,',
        DATABASE_SSL: 'true',
      }),
    ).toMatchObject({
      PORT: 8080,
      TRUST_PROXY: 1,
      CORS_ORIGINS: ['http://localhost:3001', 'https://a.com'],
      DATABASE_SSL: true,
    });
    expect(readConfig({ ...required, DATABASE_SSL: 'false' })).toMatchObject({
      DATABASE_SSL: false,
    });
  });

  it('accepts host, name and password instead of a database URL', () => {
    const config = {
      ...required,
      DATABASE_URL: '',
      DATABASE_HOST: 'h',
      DATABASE_NAME: 'd',
      DATABASE_PASSWORD: 'p',
    };
    expect(readConfig(config)).toMatchObject({
      DATABASE_HOST: 'h',
      DATABASE_PORT: 5432,
      DATABASE_USER: 'postgres',
    });
  });

  it('names every missing variable at once', () => {
    let message = '';
    try {
      readConfig({ DATABASE_HOST: 'h' });
    } catch (error) {
      message = (error as Error).message;
    }
    for (const name of [
      'JWT_SECRET',
      'WEBSITE_URL',
      'REDIS_URL',
      'RABBITMQ_URL',
      'DATABASE_NAME',
      'DATABASE_PASSWORD',
    ]) {
      expect(message).toContain(name);
    }
    expect(message).not.toContain('DATABASE_HOST');
  });

  it.each([
    ['NODE_ENV', 'prod'],
    ['PORT', 'abc'],
    ['TRUST_PROXY', 'true'],
    ['CORS_ORIGINS', 'https://a.com/'],
    ['WEBSITE_URL', 'nabdora'],
    ['JWT_SECRET', 'short'],
    ['DATABASE_URL', 'mysql://h/d'],
    ['DATABASE_SSL', 'yes'],
    ['DATABASE_POOL_MAX', '0'],
    ['REDIS_URL', 'localhost:6379'],
    ['RABBITMQ_URL', 'localhost:5672'],
    ['SMTP_URL', 'smtp.example.com'],
    ['TWILIO_ACCOUNT_SID', 'AC123'],
    ['TWILIO_FROM', '01001234567'],
    ['S3_ENDPOINT', 'https://a.com/bucket'],
    ['FILES_PUBLIC_URL', 'images.test'],
  ])('rejects a wrong %s without printing its value', (name, value) => {
    const read = () => readConfig({ ...required, [name]: value });
    expect(read).toThrow(name);
    if (name === 'JWT_SECRET' || name.endsWith('_URL')) {
      expect(read).not.toThrow(value);
    }
  });

  it('requires real email settings in production', () => {
    const production = { ...required, NODE_ENV: 'production' };
    expect(() => readConfig(production)).toThrow(
      /DASHBOARD_URL[^]*SMTP_URL[^]*MAIL_FROM/,
    );
    expect(() =>
      readConfig({
        ...production,
        SMTP_URL: 'smtps://u:p@smtp.example.com',
        MAIL_FROM: 'Nabdora <no-reply@example.com>',
        DASHBOARD_URL: 'https://app.example.com/',
      }),
    ).not.toThrow();
  });

  it('reads the Firebase key file, and refuses a broken one without printing it', () => {
    const file = {
      project_id: 'demo',
      client_email: 'a@demo.iam.gserviceaccount.com',
      private_key: generateKeyPairSync('ed25519').privateKey.export({
        type: 'pkcs8',
        format: 'pem',
      }),
    };
    const read = (value: string) =>
      readConfig({ ...required, FIREBASE_SERVICE_ACCOUNT: value })
        .FIREBASE_SERVICE_ACCOUNT;
    expect(read('')).toBeUndefined();
    expect(read(JSON.stringify(file, null, 2))).toMatchObject({
      projectId: 'demo',
      privateKey: file.private_key,
    });
    for (const broken of [
      '{',
      JSON.stringify({ ...file, private_key: 'secret-key' }),
      JSON.stringify({ ...file, project_id: undefined }),
    ]) {
      expect(() => read(broken)).toThrow('FIREBASE_SERVICE_ACCOUNT');
      expect(() => read(broken)).not.toThrow('secret-key');
    }
  });

  it('takes a value nobody filled in yet as missing', () => {
    const waiting = {
      SMTP_URL: 'change-me',
      TWILIO_ACCOUNT_SID: 'change-me',
      TWILIO_AUTH_TOKEN: 'change-me',
      TWILIO_FROM: 'change-me',
      FIREBASE_SERVICE_ACCOUNT: 'change-me',
      S3_ENDPOINT: 'change-me',
      S3_ACCESS_KEY_ID: 'change-me',
      S3_SECRET_ACCESS_KEY: 'change-me',
      FILES_PUBLIC_BUCKET: 'change-me',
      FILES_PUBLIC_URL: 'change-me',
    };
    const config = readConfig({ ...required, ...waiting });
    for (const name of Object.keys(waiting)) {
      expect(config[name as keyof typeof config]).toBeUndefined();
    }
    expect(() => readConfig({ ...required, JWT_SECRET: 'change-me' })).toThrow(
      'JWT_SECRET',
    );
  });
});
