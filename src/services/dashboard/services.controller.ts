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
  Put,
  Query,
  UploadedFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { UploadImage } from '../../files/upload-image.decorator.js';
import { Page } from '../../response/response.interceptor.js';
import { ServicesService } from '../services/services.service.js';
import {
  CreateServiceDto,
  ServiceListDto,
  toServiceResponse,
  UpdateServiceDto,
} from './services.dto.js';

@Controller('dashboard/services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @RequirePermission('services.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: ServiceListDto) {
    const [items, total] = await this.services.list(user, query);
    return new Page(items.map(toServiceResponse), total, query);
  }

  @Get(':id')
  @RequirePermission('services.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toServiceResponse(await this.services.get(user, id));
  }

  @Post()
  @RequirePermission('services.create')
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateServiceDto) {
    return toServiceResponse(await this.services.create(user, dto));
  }

  @Patch(':id')
  @RequirePermission('services.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
  ) {
    return toServiceResponse(await this.services.update(user, id, dto));
  }

  @Post(':id/disable')
  @HttpCode(204)
  @RequirePermission('services.update')
  async disable(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.services.disable(user, id);
  }

  @Post(':id/enable')
  @HttpCode(204)
  @RequirePermission('services.update')
  async enable(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.services.enable(user, id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('services.delete')
  async delete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.services.delete(user, id);
  }

  @Put(':id/image')
  @RequirePermission('services.update')
  @UploadImage('serviceImage')
  setImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.services.setImage(user, id, file?.buffer);
  }

  @Delete(':id/image')
  @HttpCode(204)
  @RequirePermission('services.update')
  async removeImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.services.removeImage(user, id);
  }
}
