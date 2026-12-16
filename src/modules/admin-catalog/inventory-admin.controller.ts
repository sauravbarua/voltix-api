import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { InventoryRow, Page, StockMovement } from './admin-catalog.types';
import { IdParams } from './ids.params';
import { InventoryAdminService } from './inventory-admin.service';
import { ZodValidationPipe } from 'nestjs-zod';
import { InventoryQuery, MovementsQuery, type StockChange, stockChangeSchema } from './stock.body';

@Roles('ADMIN')
@Controller('admin')
export class InventoryAdminController {
  constructor(private readonly inventory: InventoryAdminService) {}

  @Post('variants/:id/stock')
  @HttpCode(200)
  change(
    @CurrentUser() user: AuthUser,
    @Param() params: IdParams,
    @Body(new ZodValidationPipe(stockChangeSchema)) body: StockChange,
  ): Promise<{ variantId: string; stockAvailable: number }> {
    return this.inventory.change(user.id, params.id, body);
  }

  @Get('variants/:id/stock-movements')
  movements(
    @Param() params: IdParams,
    @Query() query: MovementsQuery,
  ): Promise<Page<StockMovement>> {
    return this.inventory.movements(params.id, query);
  }

  @Get('inventory')
  list(@Query() query: InventoryQuery): Promise<Page<InventoryRow>> {
    return this.inventory.list(query);
  }
}
