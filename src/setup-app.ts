import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppConfig } from './config/app-config.js';

/** Settings of the HTTP server, shared by `main.ts` and the tests. */
export function setupApp(app: NestExpressApplication): void {
  const { CORS_ORIGINS: origins, TRUST_PROXY } = app.get(AppConfig);
  // credentials: the refresh token is a cookie.
  app.enableCors({ origin: origins, credentials: true });
  app.enableCsrfProtection({ trustedOrigins: origins });
  app.set('trust proxy', TRUST_PROXY);
}
