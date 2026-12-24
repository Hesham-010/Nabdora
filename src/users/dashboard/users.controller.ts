import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { Page } from '../../response/response.interceptor.js';
import { UsersService } from '../services/users.service.js';
import {
  CreateUserDto,
  toUserResponse,
  UpdateUserDto,
  UserListDto,
} from './users.dto.js';

@Controller('dashboard/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermission('users.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: UserListDto) {
    const [items, total] = await this.users.list(user, query);
    return new Page(items.map(toUserResponse), total, query);
  }

  /** `temporaryPassword` is shown this once. */
  @Post()
  @RequirePermission('users.create')
  async create(@CurrentUser() actor: AuthUser, @Body() dto: CreateUserDto) {
    const { user, temporaryPassword } = await this.users.create(actor, dto);
    return { ...toUserResponse(user), temporaryPassword };
  }

  @Patch(':id')
  @RequirePermission('users.update')
  async update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return toUserResponse(await this.users.update(actor, id, dto));
  }

  @Post(':id/disable')
  @HttpCode(204)
  @RequirePermission('users.disable')
  async disable(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.users.disable(actor, id);
  }

  @Post(':id/enable')
  @HttpCode(204)
  @RequirePermission('users.disable')
  async enable(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.users.enable(actor, id);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @RequirePermission('users.resetPassword')
  resetPassword(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.resetPassword(actor, id);
  }
}
