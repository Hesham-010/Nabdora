import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { InvoicesService } from '../services/invoices.service.js';
import { IssuingService } from '../services/issuing.service.js';
import { PaymentsService } from '../services/payments.service.js';
import {
  DiscountDto,
  ForgottenListDto,
  InvoiceListDto,
  IssueInvoiceDto,
  PaymentDto,
  ReasonDto,
  RefundDto,
  toBalance,
  toInvoiceItem,
  toInvoiceResponse,
  toUnbilled,
} from './payments.dto.js';

/** 31 days at most, so the whole list is worked out and one page of it is sent. */
const pageOf = <T>(items: T[], query: ListQueryDto) =>
  new Page(
    items.slice((query.page - 1) * query.limit, query.page * query.limit),
    items.length,
    query,
  );

/** An invoice the user may not see answers 404 on every route here. */
@Controller('dashboard/invoices')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly issuing: IssuingService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @RequirePermission('payments.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: InvoiceListDto) {
    const [items, total] = await this.invoices.list(user, query);
    return new Page(items.map(toInvoiceItem), total, query);
  }

  /** Closed visits with something nobody asked money for. */
  @Get('unbilled')
  @RequirePermission('payments.view')
  async unbilled(
    @CurrentUser() user: AuthUser,
    @Query() query: ForgottenListDto,
  ) {
    const visits = await this.issuing.listUnbilled(user, query.from);
    return pageOf(visits.map(toUnbilled), query);
  }

  /** Money taken for a visit that did not take place. */
  @Get('attention')
  @RequirePermission('payments.view')
  async attention(
    @CurrentUser() user: AuthUser,
    @Query() query: ForgottenListDto,
  ) {
    const invoices = await this.invoices.listMissed(user, query.from);
    return pageOf(invoices.map(toInvoiceItem), query);
  }

  /** What one patient owes. */
  @Get('balance/:patientId')
  @RequirePermission('payments.view')
  async balance(
    @CurrentUser() user: AuthUser,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    return toBalance(await this.invoices.balanceOf(user, patientId));
  }

  @Get(':id')
  @RequirePermission('payments.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqLang() lang: Lang,
  ) {
    return toInvoiceResponse(await this.invoices.get(user, id), lang);
  }

  /** It never changes after this. With a discount, it needs `payments.discount` too. */
  @Post()
  @RequirePermission('payments.create')
  async issue(
    @CurrentUser() user: AuthUser,
    @Body() dto: IssueInvoiceDto,
    @ReqLang() lang: Lang,
  ) {
    return this.get(user, await this.issuing.issue(user, dto), lang);
  }

  @Post(':id/payments')
  @RequirePermission('payments.create')
  async pay(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PaymentDto,
    @ReqLang() lang: Lang,
  ) {
    await this.payments.pay(user, id, dto);
    return this.get(user, id, lang);
  }

  @Post(':id/discounts')
  @RequirePermission('payments.discount')
  async discount(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DiscountDto,
    @ReqLang() lang: Lang,
  ) {
    await this.payments.discount(user, id, dto);
    return this.get(user, id, lang);
  }

  @Post(':id/refunds')
  @RequirePermission('payments.refund')
  async refund(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundDto,
    @ReqLang() lang: Lang,
  ) {
    await this.payments.refund(user, id, dto);
    return this.get(user, id, lang);
  }

  /** A payment, a discount or a refund that was typed wrong, on the same day. */
  @Post(':id/entries/:entryId/cancel')
  @HttpCode(200)
  @RequirePermission('payments.refund')
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() { reason }: ReasonDto,
    @ReqLang() lang: Lang,
  ) {
    await this.payments.cancel(user, id, entryId, reason);
    return this.get(user, id, lang);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('payments.refund')
  async void(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: ReasonDto,
    @ReqLang() lang: Lang,
  ) {
    await this.payments.void(user, id, reason);
    return this.get(user, id, lang);
  }
}
