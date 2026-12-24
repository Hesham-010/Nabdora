import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  In,
  IsNull,
  type QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersRepository extends BaseRepository<User> {
  constructor(@InjectRepository(User) repository: Repository<User>) {
    super(repository);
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
