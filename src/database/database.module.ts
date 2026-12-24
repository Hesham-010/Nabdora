import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { validateEnv } from './env.validation.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        // DATABASE_URL wins; otherwise connect with host/name/password (validated in validateEnv).
        ...(config.get('DATABASE_URL')
          ? { url: config.getOrThrow<string>('DATABASE_URL') }
          : {
              host: config.getOrThrow<string>('DATABASE_HOST'),
              port: Number(config.get('DATABASE_PORT') ?? 5432),
              username: config.get('DATABASE_USER') ?? 'postgres',
              password: config.getOrThrow<string>('DATABASE_PASSWORD'),
              database: config.getOrThrow<string>('DATABASE_NAME'),
            }),
        ssl: config.get('DATABASE_SSL') === 'true' ? { rejectUnauthorized: false } : false,
        autoLoadEntities: true,
        // Schema changes are SQL files in database/, never auto-sync.
        synchronize: false,
        // Wraps each condition in parentheses, so an OR inside andWhere() cannot bypass the clinic filter.
        isolateWhereStatements: true,
        // Not 'error': it prints the values of a failed query, which may be patient data. AllExceptionsFilter logs it without them.
        logging: ['warn'],
        retryAttempts: 5,
        retryDelay: 3000,
        extra: { max: Number(config.get('DATABASE_POOL_MAX') ?? 10) },
      }),
    }),
  ],
})
export class DatabaseModule {}
