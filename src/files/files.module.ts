import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppConfig } from '../config/app-config.js';
import { StoredFile } from './file.entity.js';
import { FilesRepository } from './files.repository.js';
import { PUBLIC_DISK, publicDiskFrom } from './public-disk.js';
import { FilesService } from './services/files.service.js';
import { PrivateFilesService } from './services/private-files.service.js';

/** Has no routes: each feature has the upload route of its own images. */
@Module({
  imports: [TypeOrmModule.forFeature([StoredFile])],
  providers: [
    { provide: PUBLIC_DISK, inject: [AppConfig], useFactory: publicDiskFrom },
    FilesRepository,
    FilesService,
    PrivateFilesService,
  ],
  exports: [FilesService, PrivateFilesService],
})
export class FilesModule {}
