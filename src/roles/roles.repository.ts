import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { Role } from './role.entity.js';

@Injectable()
export class RolesRepository extends BaseRepository<Role> {
  constructor(@InjectRepository(Role) repository: Repository<Role>) {
    super(repository);
  }

  findAll(clinicId: string): Promise<Role[]> {
    return this.repository.findBy({ clinicId });
  }

  existsByName(clinicIds: string[], name: string): Promise<boolean> {
    return this.repository.existsBy({ clinicId: In(clinicIds), name });
  }

  findOwner(clinicId: string): Promise<Role | null> {
    return this.repository.findOneBy({ clinicId, isOwner: true });
  }

  async deleteWith(manager: EntityManager, clinicIds: string[]): Promise<void> {
    await manager.delete(Role, { clinicId: In(clinicIds) });
  }

  async insertAll(
    manager: EntityManager,
    rows: Pick<Role, 'clinicId' | 'name' | 'isOwner' | 'permissions'>[],
  ): Promise<Role[]> {
    const roles = manager.create(Role, rows);
    await manager.insert(Role, roles);
    return roles;
  }
}
