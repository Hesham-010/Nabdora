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
import { ClinicImagesService } from '../services/clinic-images.service.js';
import { ClinicsService } from '../services/clinics.service.js';
import {
  BranchListDto,
  CreateBranchDto,
  ImageOrderDto,
  toBranchResponse,
  UpdateBranchDto,
} from './clinics.dto.js';

@Controller('dashboard/branches')
export class BranchesController {
  constructor(
    private readonly clinics: ClinicsService,
    private readonly images: ClinicImagesService,
  ) {}

  @Get()
  @RequirePermission('branches.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: BranchListDto) {
    const [items, total] = await this.clinics.listBranches(user, query);
    return new Page(items.map(toBranchResponse), total, query);
  }

  @Get(':id')
  @RequirePermission('branches.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toBranchResponse(await this.clinics.find(user, 'branch', id));
  }

  @Post()
  @RequirePermission('branches.create')
  async create(
    @CurrentUser() user: AuthUser,
    @Body() { clinicId, ...data }: CreateBranchDto,
  ) {
    return toBranchResponse(
      await this.clinics.createBranch(user, clinicId, data),
    );
  }

  @Patch(':id')
  @RequirePermission('branches.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return toBranchResponse(await this.clinics.update(user, 'branch', id, dto));
  }

  /** Every account of the branch stops at once. Nothing is deleted. */
  @Post(':id/disable')
  @HttpCode(204)
  @RequirePermission('branches.disable')
  async disable(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.clinics.setBranchDisabled(user, id, true);
  }

  @Post(':id/enable')
  @HttpCode(204)
  @RequirePermission('branches.disable')
  async enable(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.clinics.setBranchDisabled(user, id, false);
  }

  /** The first is the cover. */
  @Get(':id/images')
  @RequirePermission('branches.view')
  listImages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.images.list(user, 'branch', id);
  }

  @Post(':id/images')
  @RequirePermission('branches.update')
  @UploadImage('clinicImage')
  addImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.images.add(user, 'branch', id, file?.buffer);
  }

  @Put(':id/images/order')
  @RequirePermission('branches.update')
  reorderImages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { imageIds }: ImageOrderDto,
  ) {
    return this.images.reorder(user, 'branch', id, imageIds);
  }

  @Delete(':id/images/:imageId')
  @HttpCode(204)
  @RequirePermission('branches.update')
  async removeImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    await this.images.remove(user, 'branch', id, imageId);
  }
}
