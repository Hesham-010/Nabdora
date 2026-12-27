import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  CurrentUser,
  EmailVerificationService,
  PasswordResetService,
  Public,
} from '@nestjs/authentication';
import type { Request, Response } from 'express';
import { AppException } from '../../errors/app.exception.js';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { PatientAccountsService } from '../../patient-accounts/services/patient-accounts.service.js';
import { SignedInPatient } from '../access.decorators.js';
import { EmailDto, LinkTokenDto, ResetPasswordDto } from '../email.dto.js';
import { LimitAttempts, LimitEmails } from '../limit-attempts.js';
import type { AuthPatient } from '../principals.js';
import { RefreshCookie } from '../refresh-cookie.js';
import { DeviceSessionsService } from '../services/device-sessions.service.js';
import {
  PatientLanguageDto,
  PatientSignInDto,
  PatientSignUpDto,
} from './patient-auth.dto.js';

const cookie = new RefreshCookie('website');

/**
 * Patients sign in on the website only. Until they confirm their email they
 * are guests with an account: `@SignedInPatient()` refuses them elsewhere.
 */
@Controller('website/auth')
export class PatientAuthController {
  private readonly logger = new Logger(PatientAuthController.name);

  constructor(
    private readonly patients: PatientAccountsService,
    private readonly devices: DeviceSessionsService,
    private readonly verification: EmailVerificationService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  @Post('sign-up')
  @Public()
  @LimitAttempts()
  async signUp(
    @Body() { name, email, password }: PatientSignUpDto,
    @ReqLang() lang: Lang,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const account = await this.patients.register(name, email, password, lang);
    try {
      await this.verification.send(account);
    } catch {
      // The account exists and the patient can ask for the link again. No address in the log.
      this.logger.error(
        `Could not send the confirmation email of ${account.id}`,
      );
    }
    return cookie.send(
      response,
      await this.devices.start(account.id, userAgent),
    );
  }

  @Post('sign-in')
  @HttpCode(200)
  @Public()
  @LimitAttempts()
  async signIn(
    @Body() { email, password }: PatientSignInDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const id = await this.patients.verifyPassword(email, password);
    if (!id) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS');
    }
    return cookie.send(response, await this.devices.start(id, userAgent));
  }

  @Post('refresh')
  @HttpCode(200)
  @Public()
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return cookie.send(
      response,
      await this.devices.refresh(cookie.read(request)),
    );
  }

  @Post('sign-out')
  @HttpCode(204)
  @Public()
  async signOut(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.devices.signOut(cookie.read(request));
    cookie.clear(response);
  }

  @Get('me')
  @SignedInPatient({ verifiedEmail: false })
  me(@CurrentUser() { id, name, email, emailVerified, lang }: AuthPatient) {
    return { id, name, email, emailVerified, lang };
  }

  /** The language of the messages sent to the patient. It starts as the `x-lang` of the sign-up. */
  @Patch('language')
  @HttpCode(204)
  @SignedInPatient({ verifiedEmail: false })
  async changeLanguage(
    @CurrentUser() { id }: AuthPatient,
    @Body() { lang }: PatientLanguageDto,
  ) {
    await this.patients.setLang(id, lang);
  }

  /** The page the link opens posts the token here: mail scanners open links themselves. */
  @Post('email/verify')
  @HttpCode(204)
  @Public()
  async verifyEmail(@Body() { token }: LinkTokenDto) {
    if (!(await this.verification.verify(token))) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_LINK');
    }
  }

  @Post('email/resend')
  @HttpCode(204)
  @SignedInPatient({ verifiedEmail: false })
  @LimitEmails()
  async resendVerification(@CurrentUser() patient: AuthPatient) {
    if (patient.emailVerified) {
      throw new AppException(HttpStatus.CONFLICT, 'EMAIL_ALREADY_VERIFIED');
    }
    await this.verification.send(patient);
  }

  /** Answers the same whether or not the email has an account. */
  @Post('password/forgot')
  @HttpCode(204)
  @Public()
  @LimitEmails()
  forgotPassword(@Body() { email }: EmailDto) {
    this.passwordReset.request(email);
  }

  /** Signs every device out. */
  @Post('password/reset')
  @HttpCode(204)
  @Public()
  async resetPassword(@Body() { token, password }: ResetPasswordDto) {
    if (!(await this.passwordReset.reset(token, password))) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_LINK');
    }
  }

  @Get('sessions')
  @SignedInPatient({ verifiedEmail: false })
  sessions(@CurrentUser() patient: AuthPatient) {
    return this.devices.list(patient.id, patient.sessionId);
  }

  @Delete('sessions/others')
  @HttpCode(204)
  @SignedInPatient({ verifiedEmail: false })
  async endOthers(@CurrentUser() patient: AuthPatient) {
    await this.devices.endOthers(patient.id, patient.sessionId);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @SignedInPatient({ verifiedEmail: false })
  async endSession(
    @CurrentUser() patient: AuthPatient,
    @Param('id') id: string,
  ) {
    await this.devices.end(patient.id, id);
  }
}
