import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  In,
  IsNull,
  Not,
  type QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersRepository extends BaseRepository<User> {
  constructor(@InjectRepository(User) repository: Repository<User>) {
    super(repository);
  }

  /** `list()`, of these users only. */
  listAmong(
    clinicIds: string[],
    ids: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[User[], number]> {
    return buildListQuery(this.repository, clinicIds, query, config)
      .andWhere('user.id = ANY(:ids)', { ids })
      .getManyAndCount();
  }

  findActive(clinicIds: string[], ids: string[]): Promise<User[]> {
    return this.repository.find({
      where: { id: In(ids), clinicId: In(clinicIds), disabledAt: IsNull() },
      order: { nameAr: 'ASC', id: 'ASC' },
    });
  }

  /** The disabled ones too. */
  findAll(
    clinicIds: string[],
    ids: string[],
    manager: EntityManager = this.repository.manager,
  ): Promise<User[]> {
    return manager.findBy(User, { id: In(ids), clinicId: In(clinicIds) });
  }

  /** Everyone who works in these places now. */
  findStaff(clinicIds: string[]): Promise<User[]> {
    return this.repository.findBy({
      clinicId: In(clinicIds),
      disabledAt: IsNull(),
    });
  }

  findByRole(roleId: string): Promise<User[]> {
    return this.repository.find({
      where: { roleId, disabledAt: IsNull() },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  findSuperAdmins(): Promise<User[]> {
    return this.repository.findBy({ isSuperAdmin: true, disabledAt: IsNull() });
  }

  /** Not the super admin, whose password is reset on the server only. */
  findByVerifiedEmail(email: string): Promise<User | null> {
    return this.repository.findOneBy({
      email,
      emailVerifiedAt: Not(IsNull()),
      disabledAt: IsNull(),
      isSuperAdmin: false,
    });
  }

  /** Returns false when the account has another email now. */
  async markVerified(
    manager: EntityManager,
    id: string,
    email: string,
  ): Promise<boolean> {
    const { affected } = await manager.update(
      User,
      { id, email },
      { emailVerifiedAt: new Date() },
    );
    return affected === 1;
  }

  async deleteWith(manager: EntityManager, clinicIds: string[]): Promise<void> {
    await manager.delete(User, { clinicId: In(clinicIds) });
  }

  // The three methods below take no clinicIds: at sign-in the clinic is not
  // known yet, and afterwards the id is the signed-in user's own.

  findByPhone(phone: string): Promise<User | null> {
    return this.repository.findOneBy({ phone });
  }

  findSelf(id: string): Promise<User | null> {
    return this.repository.findOneBy({ id });
  }

  async setOwnPassword(
    id: string,
    passwordHash: string,
    mustChangePassword: boolean,
  ): Promise<void> {
    await this.repository.update({ id }, { passwordHash, mustChangePassword });
  }

  async insertWith(manager: EntityManager, data: Partial<User>): Promise<User> {
    const user = manager.create(User, data);
    await manager.insert(User, user);
    return user;
  }

  /** `BaseRepository.update()` for changes that may also move the user to another allowed clinic. */
  async updateOrMove(
    clinicIds: string[],
    id: string,
    changes: QueryDeepPartialEntity<User>,
  ): Promise<void> {
    if (Object.values(changes).every((value) => value === undefined)) return;
    await this.repository.update({ id, clinicId: In(clinicIds) }, changes);
  }

  /**
   * Updates an owner unless that leaves the clinic without an active one.
   * Locks the owners first, so two owners cannot remove each other at once.
   */
  updateUnlessLastOwner(
    clinicIds: string[],
    owner: User,
    changes: QueryDeepPartialEntity<User>,
  ): Promise<boolean> {
    return this.repository.manager.transaction(async (manager) => {
      const owners = await manager.find(User, {
        where: { roleId: owner.roleId, disabledAt: IsNull() },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      if (owners.every(({ id }) => id === owner.id)) return false;
      await manager.update(
        User,
        { id: owner.id, clinicId: In(clinicIds) },
        changes,
      );
      return true;
    });
  }
}
