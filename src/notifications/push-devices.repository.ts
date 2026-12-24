import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { PushDevice } from './notification.entities.js';

/** Devices belong to an account, not to a clinic, so this does not extend `BaseRepository`. */
@Injectable()
export class PushDevicesRepository {
  constructor(
    @InjectRepository(PushDevice)
    private readonly repository: Repository<PushDevice>,
  ) {}

  /** One token per session. A token that another account used on the same device moves to this one. */
  save(device: PushDevice): Promise<void> {
    return this.repository.manager.transaction(async (manager) => {
      const { token, sessionId } = device;
      await manager.delete(PushDevice, { token, sessionId: Not(sessionId) });
      await manager.upsert(PushDevice, device, ['sessionId']);
    });
  }

  async tokensOf(accountId: string): Promise<string[]> {
    const devices = await this.repository.findBy({ accountId });
    return devices.map(({ token }) => token);
  }

  async deleteToken(token: string): Promise<void> {
    await this.repository.delete({ token });
  }
}
