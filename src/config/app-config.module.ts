import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppConfig, readConfig } from './app-config.js';

/** Reads `.env` once at startup. Any provider can inject `AppConfig`. */
@Global()
@Module({
  // Loads .env into process.env, without replacing variables already set there.
  imports: [ConfigModule.forRoot()],
  providers: [
    { provide: AppConfig, useFactory: () => readConfig(process.env) },
  ],
  exports: [AppConfig],
})
export class AppConfigModule {}
