import { createPrivateKey } from 'node:crypto';
import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

const withoutDatabaseUrl = ValidateIf((c: AppConfig) => !c.DATABASE_URL);
const inProduction = ValidateIf((c: AppConfig) => c.NODE_ENV === 'production');

export interface FirebaseAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** Null when it is not a usable key file, which the rule below then refuses. */
function parseFirebaseAccount(json: string): FirebaseAccount | null {
  try {
    const {
      project_id: projectId,
      client_email: clientEmail,
      private_key: privateKey,
    } = JSON.parse(json) as Record<string, string>;
    createPrivateKey(privateKey);
    return projectId && clientEmail
      ? { projectId, clientEmail, privateKey }
      : null;
  } catch {
    return null;
  }
}

/**
 * Every setting of the server, named as in `.env`. A field without a default is
 * required, unless it is marked optional with `?`. `.env.example` explains them.
 */
export class AppConfig {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: string = 'development';

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(65535)
  PORT: number = 3000;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  TRUST_PROXY: number = 0;

  @Transform(({ value }) =>
    String(value)
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  @Matches(/^https?:\/\/[^/\s]+$/, {
    each: true,
    message:
      'CORS_ORIGINS must be addresses like https://example.com, separated by commas, with no path or slash at the end',
  })
  CORS_ORIGINS: string[] = [];

  @Transform(({ value }) => String(value).replace(/\/$/, ''))
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
    require_tld: false,
  })
  WEBSITE_URL: string;

  @Transform(({ value }) => String(value).replace(/\/$/, ''))
  @ValidateIf(
    (c: AppConfig) =>
      c.NODE_ENV === 'production' || c.DASHBOARD_URL !== undefined,
  )
  @IsUrl(
    {
      protocols: ['http', 'https'],
      require_protocol: true,
      require_tld: false,
    },
    {
      message:
        'DASHBOARD_URL must be an address like https://app.example.com. It is required in production',
    },
  )
  DASHBOARD_URL?: string;

  @MinLength(32)
  JWT_SECRET: string;

  @ValidateIf((c: AppConfig) => !!c.DATABASE_URL)
  @Matches(/^postgres(ql)?:\/\//, {
    message: 'DATABASE_URL must be a postgres:// connection string',
  })
  DATABASE_URL?: string;

  @withoutDatabaseUrl
  @IsNotEmpty({ message: 'Set DATABASE_URL, or $property' })
  DATABASE_HOST: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  DATABASE_PORT: number = 5432;

  @IsNotEmpty()
  DATABASE_USER: string = 'postgres';

  @withoutDatabaseUrl
  @IsNotEmpty({ message: 'Set DATABASE_URL, or $property' })
  DATABASE_PASSWORD: string;

  @withoutDatabaseUrl
  @IsNotEmpty({ message: 'Set DATABASE_URL, or $property' })
  DATABASE_NAME: string;

  // Not @Type(() => Boolean), which turns the text 'false' into true.
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean({ message: 'DATABASE_SSL must be true or false' })
  DATABASE_SSL: boolean = false;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  DATABASE_POOL_MAX: number = 10;

  @Matches(/^rediss?:\/\//, {
    message: 'REDIS_URL must be a redis:// or rediss:// address',
  })
  REDIS_URL: string;

  @Matches(/^amqps?:\/\//, {
    message: 'RABBITMQ_URL must be an amqp:// or amqps:// address',
  })
  RABBITMQ_URL: string;

  @ValidateIf((c: AppConfig) => c.NODE_ENV === 'production' || !!c.SMTP_URL)
  @Matches(/^smtps?:\/\//, {
    message:
      'SMTP_URL must be an smtp:// or smtps:// address. It is required in production',
  })
  SMTP_URL?: string;

  @inProduction
  @IsNotEmpty({ message: 'MAIL_FROM is required in production' })
  MAIL_FROM?: string;

  @Transform(({ value }) => parseFirebaseAccount(String(value)))
  @ValidateIf((c: AppConfig) => c.FIREBASE_SERVICE_ACCOUNT !== undefined)
  @IsObject({
    message:
      'FIREBASE_SERVICE_ACCOUNT must be the whole JSON key file of a Firebase service account, between single quotes',
  })
  FIREBASE_SERVICE_ACCOUNT?: FirebaseAccount;

  @ValidateIf((c: AppConfig) => c.TWILIO_ACCOUNT_SID !== undefined)
  @Matches(/^AC[0-9a-f]{32}$/i, {
    message: 'TWILIO_ACCOUNT_SID must be AC and 32 letters and digits',
  })
  TWILIO_ACCOUNT_SID?: string;

  @IsOptional()
  @IsNotEmpty()
  TWILIO_AUTH_TOKEN?: string;

  @ValidateIf((c: AppConfig) => c.TWILIO_FROM !== undefined)
  @Matches(/^(\+[1-9]\d{6,14}|(?=.*[a-z])[a-z\d ]{1,11})$/i, {
    message:
      'TWILIO_FROM must be a Twilio number like +15551234567, or a sender name of up to 11 English letters and digits',
  })
  TWILIO_FROM?: string;

  @ValidateIf((c: AppConfig) => c.S3_ENDPOINT !== undefined)
  @Matches(/^https?:\/\/[^/\s]+$/, {
    message:
      'S3_ENDPOINT must be an address like https://<account>.r2.cloudflarestorage.com, with no path or slash at the end',
  })
  S3_ENDPOINT?: string;

  @IsOptional()
  @IsNotEmpty()
  S3_ACCESS_KEY_ID?: string;

  @IsOptional()
  @IsNotEmpty()
  S3_SECRET_ACCESS_KEY?: string;

  @IsOptional()
  @IsNotEmpty()
  FILES_PUBLIC_BUCKET?: string;

  @ValidateIf((c: AppConfig) => c.FILES_PUBLIC_URL !== undefined)
  @Matches(/^https?:\/\/[^/\s]+$/, {
    message:
      'FILES_PUBLIC_URL must be an address like https://files.example.com, with no path or slash at the end',
  })
  FILES_PUBLIC_URL?: string;

  @ValidateIf((c: AppConfig) => c.PATIENT_FILES_KEY !== undefined)
  @Matches(/^[\w-]{43}$/, {
    message:
      'PATIENT_FILES_KEY must be 32 random bytes in base64url: generate it with the command in .env.example',
  })
  PATIENT_FILES_KEY?: string;
}

/** What `.env` holds until the owner puts the real value. */
const PLACEHOLDER = 'change-me';

/** Throws one error naming every missing or wrong variable, never its value. */
export function readConfig(env: Record<string, string | undefined>): AppConfig {
  // An empty variable, or one nobody filled in yet, counts as a missing one.
  const set = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v && v !== PLACEHOLDER),
  );
  const config = plainToInstance(AppConfig, set);
  // whitelist: drops the machine's other variables.
  const errors = validateSync(config, { whitelist: true });
  if (errors.length) {
    const problems = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    throw new Error(`Wrong settings, check .env:\n- ${problems.join('\n- ')}`);
  }
  return config;
}
