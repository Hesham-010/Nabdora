import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { RolesController } from './dashboard/roles.controller.js';
import { Role } from './role.entity.js';
import { RolesRepository } from './roles.repository.js';
import { RolesService } from './services/roles.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Role]), ClinicsModule],
  controllers: [RolesController],
  providers: [RolesRepository, RolesService],
  exports: [RolesService],
})
export class RolesModule {}
