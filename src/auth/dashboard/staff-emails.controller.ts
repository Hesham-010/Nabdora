import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { AppException } from '../../errors/app.exception.js';
import { EmailDto, LinkTokenDto, ResetPasswordDto } from '../email.dto.js';
import { LimitEmails } from '../limit-attempts.js';
import { StaffEmailsService } from '../services/staff-emails.service.js';
import { PhoneDto } from './auth.dto.js';

/** For people who cannot sign in yet, or forgot the password. */
@Controller('dashboard/auth')
export class StaffEmailsController {
  constructor(private readonly emails: StaffEmailsService) {}

  /** The page the link opens posts the token here: mail scanners open links themselves. */
  @Post('email/verify')
  @HttpCode(204)
  @Public()
  async verify(@Body() { token }: LinkTokenDto) {
    if (!(await this.emails.verify(token))) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_LINK');
    }
  }

  /** Answers the same whether or not the phone has an account. */
  @Post('email/resend')
  @HttpCode(204)
  @Public()
  @LimitEmails()
  async resend(@Body() { phone }: PhoneDto) {
    await this.emails.resendVerification(phone);
  }

  /** Works for a confirmed email. Answers the same whether or not it has an account. */
  @Post('password/forgot')
  @HttpCode(204)
  @Public()
  @LimitEmails()
  forgotPassword(@Body() { email }: EmailDto) {
    this.emails.requestPasswordReset(email);
  }

  /** Signs every device out. */
  @Post('password/reset')
  @HttpCode(204)
  @Public()
  async resetPassword(@Body() { token, password }: ResetPasswordDto) {
    if (!(await this.emails.resetPassword(token, password))) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_LINK');
    }
  }
}
