import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { InvoicesService } from '../services/invoices.service.js';
import { PaymentSettingsService } from '../services/payment-settings.service.js';
import { PaymentsService } from '../services/payments.service.js';
import {
  DailyDto,
  PatientPaymentDto,
  PaymentSettingsDto,
  toBalance,
  toDaily,
  toPaymentSettings,
} from './payments.dto.js';

@Controller('dashboard/payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly invoices: InvoicesService,
  ) {}

  /** One amount for everything the patient owes, from the oldest invoice. Returns what is left. */
  @Post()
  @RequirePermission('payments.create')
  async pay(
    @CurrentUser() user: AuthUser,
    @Body() { patientId, ...money }: PatientPaymentDto,
  ) {
    const invoiceIds = await this.payments.payFor(user, patientId, money);
    const balance = await this.invoices.balanceOf(user, patientId);
    return { invoiceIds, ...toBalance(balance) };
  }

  /** What came in and went out, by place, person and method. */
  @Get('daily')
  @RequirePermission('payments.view')
  async daily(@CurrentUser() user: AuthUser, @Query() query: DailyDto) {
    return toDaily(await this.invoices.daily(user, query));
  }
}

/** One set of rules for a main clinic and its branches. */
@Controller('dashboard/clinics/:id/payment-settings')
export class PaymentSettingsController {
  constructor(private readonly settings: PaymentSettingsService) {}

  @Get()
  @RequirePermission('clinic.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toPaymentSettings(await this.settings.get(user, id));
  }

  @Patch()
  @RequirePermission('clinic.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PaymentSettingsDto,
  ) {
    return toPaymentSettings(await this.settings.update(user, id, dto));
  }
}
