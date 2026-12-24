import {
  Body,
  Controller,
  Delete,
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
import { grantablePermissions } from '../../auth/permissions.js';
import type { AuthUser } from '../../auth/principals.js';
import { Page } from '../../response/response.interceptor.js';
import { RolesService } from '../services/roles.service.js';
import {
  CreateRoleDto,
  RoleListDto,
  toRoleResponse,
  UpdateRoleDto,
} from './roles.dto.js';

@Controller('dashboard/roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermission('roles.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: RoleListDto) {
    const [items, total] = await this.roles.list(user, query);
    return new Page(items.map(toRoleResponse), total, query);
  }

  /** The checkboxes of the role screen. */
  @Get('permissions')
  @RequirePermission('roles.view')
  permissions() {
    return grantablePermissions;
  }

  @Post()
  @RequirePermission('roles.create')
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateRoleDto) {
    return toRoleResponse(await this.roles.create(user, dto));
  }

  @Patch(':id')
  @RequirePermission('roles.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return toRoleResponse(await this.roles.update(user, id, dto));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('roles.delete')
  async delete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.roles.delete(user, id);
  }
}
