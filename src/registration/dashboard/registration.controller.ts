import { Body, Controller, Post } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { LimitRegistrations } from '../../auth/limit-attempts.js';
import { RegistrationService } from '../services/registration.service.js';
import { RegisterClinicDto } from './registration.dto.js';

@Controller('dashboard/auth')
export class RegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  /** Nobody signs in to the new clinic before the link in the email is opened. */
  @Post('register')
  @Public()
  @LimitRegistrations()
  async register(@Body() dto: RegisterClinicDto) {
    const { clinic, owner } = await this.registration.register(dto);
    return {
      id: clinic.id,
      nameAr: clinic.nameAr,
      slug: clinic.slug,
      email: owner.email,
    };
  }
}
