import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import type { Request, Response } from 'express';
import { AppException } from '../../errors/app.exception.js';
import { UsersService } from '../../users/services/users.service.js';
import { SignedInUser } from '../access.decorators.js';
import { LimitAttempts } from '../limit-attempts.js';
import type { AuthUser } from '../principals.js';
import { RefreshCookie } from '../refresh-cookie.js';
import { DeviceSessionsService } from '../services/device-sessions.service.js';
import { ChangePasswordDto, SignInDto } from './auth.dto.js';

const cookie = new RefreshCookie('dashboard');

@Controller('dashboard/auth')
export class DashboardAuthController {
  constructor(
    private readonly users: UsersService,
    private readonly devices: DeviceSessionsService,
  ) {}

  @Post('sign-in')
  @HttpCode(200)
  @Public()
  @LimitAttempts()
  async signIn(
    @Body() { phone, password }: SignInDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const userId = await this.users.verifyPassword(phone, password);
    if (!userId) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS');
    }
    return cookie.send(response, await this.devices.start(userId, userAgent));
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

  /** Public: an expired access token must not stop anyone from signing out. */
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

  /** What the dashboard needs to show or hide its screens. The server checks again on every route. */
  @Get('me')
  @SignedInUser()
  me(@CurrentUser() user: AuthUser) {
    const { id, nameAr, nameEn, isSuperAdmin, clinicId, role } = user;
    const { clinic, mainClinic } = user;
    const { permissions, mustChangePassword } = user;
    return {
      id,
      nameAr,
      nameEn,
      isSuperAdmin,
      clinicId,
      clinic,
      mainClinic,
      role,
      permissions,
      mustChangePassword,
    };
  }

  /** Signs the other devices out. */
  @Patch('password')
  @HttpCode(204)
  @SignedInUser()
  @LimitAttempts()
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() { currentPassword, newPassword }: ChangePasswordDto,
  ) {
    await this.users.changeOwnPassword(user, currentPassword, newPassword);
  }

  @Get('sessions')
  @SignedInUser()
  sessions(@CurrentUser() user: AuthUser) {
    return this.devices.list(user.id, user.sessionId);
  }

  @Delete('sessions/others')
  @HttpCode(204)
  @SignedInUser()
  async endOthers(@CurrentUser() user: AuthUser) {
    await this.devices.endOthers(user.id, user.sessionId);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @SignedInUser()
  async endSession(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.devices.end(user.id, id);
  }
}
