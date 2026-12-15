import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { OrderParams } from '../orders/order.params';
import { InvoicesService } from './invoices.service';

@Roles('CUSTOMER')
@Controller('orders')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  // The PDF holds personal data: it is never cached.
  @Get(':id/invoice')
  async download(
    @CurrentUser() user: AuthUser,
    @Param() params: OrderParams,
    @Res() response: Response,
  ): Promise<void> {
    const { filename, pdf } = await this.invoices.forOrder(user.id, params.id);
    response
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      })
      .send(pdf);
  }
}
