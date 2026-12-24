import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppConfig } from '../config/app-config.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        type: 'postgres' as const,
        // DATABASE_URL wins; otherwise connect with host/name/password.
        ...(config.DATABASE_URL
          ? { url: config.DATABASE_URL }
          : {
              host: config.DATABASE_HOST,
              port: config.DATABASE_PORT,
              username: config.DATABASE_USER,
              password: config.DATABASE_PASSWORD,
              database: config.DATABASE_NAME,
            }),
        ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : false,
        autoLoadEntities: true,
        // Schema changes are SQL files in database/, never auto-sync.
        synchronize: false,
        // Wraps each condition in parentheses, so an OR inside andWhere() cannot bypass the clinic filter.
        isolateWhereStatements: true,
        // Not 'error': it prints the values of a failed query, which may be patient data. AllExceptionsFilter logs it without them.
        logging: ['warn'],
        retryAttempts: 5,
        retryDelay: 3000,
        extra: { max: config.DATABASE_POOL_MAX },
      }),
    }),
  ],
})
export class DatabaseModule {}
