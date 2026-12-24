import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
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
}

/** Throws one error naming every missing or wrong variable, never its value. */
export function readConfig(env: Record<string, string | undefined>): AppConfig {
  // An empty variable counts as a missing one.
  const set = Object.fromEntries(Object.entries(env).filter(([, v]) => v));
  const config = plainToInstance(AppConfig, set);
  // whitelist: drops the machine's other variables.
  const errors = validateSync(config, { whitelist: true });
  if (errors.length) {
    const problems = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    throw new Error(`Wrong settings, check .env:\n- ${problems.join('\n- ')}`);
  }
  return config;
}
