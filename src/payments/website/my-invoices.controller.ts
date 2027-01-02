import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { IsIn, IsOptional } from 'class-validator';
import { SignedInPatient } from '../../auth/access.decorators.js';
import type { AuthPatient } from '../../auth/principals.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { Lang } from '../../i18n/messages.js';
import { localize, ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { statusOf } from '../dashboard/payments.dto.js';
import {
  InvoicesService,
  type MyInvoice,
  myInvoiceList,
} from '../services/invoices.service.js';

class MyInvoiceListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(sortOptions(myInvoiceList.sort))
  declare sort?: string;
}

/** Without the staff, the reasons, and anything that was typed wrong and undone. */
const toMyInvoice = (invoice: MyInvoice, lang: Lang) => {
  const { row, place, doctor, lines, entries, paid, discount, due } = invoice;
  const nameOf = (one: { nameAr: string; nameEn: string | null }) =>
    localize(lang, one.nameAr, one.nameEn);
  const undone = new Set(entries.map(({ cancelsId }) => cancelsId));
  return {
    id: row.id,
    number: row.number,
    status: statusOf(invoice),
    place: { id: place.id, name: nameOf(place) },
    doctor: { id: doctor.id, name: nameOf(doctor) },
    total: row.total,
    discount,
    paid,
    due,
    lines: lines.map((line) => ({
      name: nameOf(line),
      quantity: line.quantity,
      price: line.price,
    })),
    payments: entries
      .filter(
        ({ id, kind }) =>
          (kind === 'payment' || kind === 'refund') && !undone.has(id),
      )
      .map((entry) => ({
        kind: entry.kind,
        amount: Math.abs(entry.paid),
        method: entry.method,
        createdAt: entry.createdAt,
      })),
    createdAt: row.createdAt,
  };
};

@Controller('website/my-files/:id/invoices')
export class MyInvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  /** A file that is not theirs answers 404. */
  @Get()
  @SignedInPatient()
  async list(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MyInvoiceListDto,
    @ReqLang() lang: Lang,
  ) {
    const [items, total] = await this.invoices.listMine(account, id, query);
    return new Page(
      items.map((item) => toMyInvoice(item, lang)),
      total,
      query,
    );
  }
}
