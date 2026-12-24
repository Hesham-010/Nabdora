import { NestFactory } from '@nestjs/core';
import { isPhoneNumber } from 'class-validator';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module.js';
import { normalizePhone } from '../auth/contact.js';
import { UsersService } from '../users/services/users.service.js';

// npm run create-super-admin -- 01001234567 "Name"
const [phoneArg = '', name = ''] = process.argv.slice(2);
const phone = normalizePhone(phoneArg);
if (!isPhoneNumber(phone) || !name.trim()) {
  console.error('Usage: npm run create-super-admin -- <phone> "<name>"');
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: ['error', 'warn'],
});
try {
  const { temporaryPassword } = await app
    .get(UsersService)
    .saveSuperAdmin(app.get(DataSource).manager, phone, name.trim());
  console.log(`Super admin: ${phone}`);
  console.log(`Temporary password, shown once: ${temporaryPassword}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await app.close();
}
