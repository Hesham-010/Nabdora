import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: './test/support/postgres.ts',
    env: {
      JWT_SECRET: 'test-only-secret-of-at-least-32-characters',
      WEBSITE_URL: 'http://localhost:3001',
      CORS_ORIGINS: 'http://localhost:3001',
      PATIENT_FILES_KEY: 'test-only-key-of-32-bytes-in-base64url-0000',
      SMTP_URL: '',
      REDIS_URL: 'redis://localhost:6379',
      RABBITMQ_URL: 'amqp://localhost:5672',
    },
  },
});
