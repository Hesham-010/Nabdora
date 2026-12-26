import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppConfig } from '../config/app-config.js';
import { applySqlFiles, SqlFileError } from './apply-sql-files.js';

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
        // Never true: it drops the constraints and indexes that only database/*.sql has.
        synchronize: false,
        // Wraps each condition in parentheses, so an OR inside andWhere() cannot bypass the clinic filter.
        isolateWhereStatements: true,
        // Not 'error': it prints the values of a failed query, which may be patient data. AllExceptionsFilter logs it without them.
        logging: ['warn'],
        retryAttempts: 5,
        retryDelay: 3000,
        toRetry: (error) => !(error instanceof SqlFileError),
        extra: { max: config.DATABASE_POOL_MAX },
      }),
      dataSourceFactory: async (options) => {
        const dataSource = await new DataSource(options!).initialize();
        try {
          await applySqlFiles(dataSource);
        } catch (error) {
          await dataSource.destroy();
          throw error;
        }
        return dataSource;
      },
    }),
  ],
})
export class DatabaseModule {}
