import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { ConsentTextsRepository } from '../consent-texts.repository.js';
import type { ConsentText } from '../patient.entities.js';

export const consentTextList: ListConfig = {
  alias: 'text',
  filters: {},
  search: [],
  sort: { version: 'text.version' },
  defaultSort: '-version',
};

/** The text patients sign. The super admin adds versions; nobody edits one. */
@Injectable()
export class ConsentTextsService {
  constructor(private readonly texts: ConsentTextsRepository) {}

  list(query: ListQueryDto): Promise<[ConsentText[], number]> {
    return this.texts.list(query, consentTextList);
  }

  /** Two at the same moment get the same number, and the database refuses one. */
  async add(
    user: AuthUser,
    data: Pick<ConsentText, 'bodyAr' | 'bodyEn'>,
  ): Promise<ConsentText> {
    const latest = await this.texts.findLatest();
    return this.texts.insert({
      ...data,
      version: (latest?.version ?? 0) + 1,
      createdBy: user.id,
    });
  }

  async current(): Promise<ConsentText> {
    const text = await this.texts.findLatest();
    if (!text) {
      throw new AppException(HttpStatus.CONFLICT, 'CONSENT_TEXT_MISSING');
    }
    return text;
  }

  /** The one the patient signed, which may be older than the current one. */
  async get(id: string): Promise<ConsentText> {
    const text = await this.texts.findById(id);
    if (!text) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return text;
  }

  async versionsOf(ids: string[]): Promise<Map<string, number>> {
    const texts = await this.texts.findByIds(ids);
    return new Map(texts.map(({ id, version }) => [id, version]));
  }
}
