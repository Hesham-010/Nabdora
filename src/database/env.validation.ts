// shortcut: hand-rolled check, swap for a Standard Schema lib (zod) once env grows.
export function validateEnv(env: Record<string, unknown>) {
  if (typeof env.JWT_SECRET !== 'string' || env.JWT_SECRET.length < 32) {
    throw new Error(
      'Set JWT_SECRET to a random value of at least 32 characters',
    );
  }
  if (typeof env.WEBSITE_URL !== 'string' || !URL.canParse(env.WEBSITE_URL)) {
    throw new Error('Set WEBSITE_URL to the address of the patients website');
  }
  if (env.NODE_ENV === 'production' && !(env.SMTP_URL && env.MAIL_FROM)) {
    throw new Error(
      'Set SMTP_URL and MAIL_FROM: without them emails are only written to the log',
    );
  }
  const url = env.DATABASE_URL;
  if (url) {
    if (typeof url !== 'string' || !/^postgres(ql)?:\/\//.test(url)) {
      throw new Error('DATABASE_URL must be a postgres:// connection string');
    }
    return env;
  }
  const missing = [
    'DATABASE_HOST',
    'DATABASE_NAME',
    'DATABASE_PASSWORD',
  ].filter((k) => !env[k]);
  if (missing.length) {
    throw new Error(
      `Set DATABASE_URL, or all of DATABASE_HOST, DATABASE_NAME, DATABASE_PASSWORD (missing: ${missing.join(', ')})`,
    );
  }
  return env;
}
