import type { NestExpressApplication } from '@nestjs/platform-express';

/** Settings of the HTTP server, shared by `main.ts` and the tests. */
export function setupApp(app: NestExpressApplication): void {
  const origins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  // credentials: the refresh token is a cookie.
  app.enableCors({ origin: origins, credentials: true });
  app.enableCsrfProtection({ trustedOrigins: origins });
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 0));
}
