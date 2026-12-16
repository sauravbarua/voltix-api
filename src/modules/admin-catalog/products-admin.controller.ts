import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AdminProduct, AdminProductSummary, Page } from './admin-catalog.types';
import { IdParams } from './ids.params';
import {
  CreateProductBody,
  ListProductsQuery,
  ProductStatusBody,
  UpdateProductBody,
} from './product.body';
import { ProductsAdminService } from './products-admin.service';

@Roles('ADMIN')
@Controller('admin/products')
export class ProductsAdminController {
  constructor(private readonly products: ProductsAdminService) {}

  @Get()
  list(@Query() query: ListProductsQuery): Promise<Page<AdminProductSummary>> {
    return this.products.list(query);
  }

  @Get(':id')
  get(@Param() params: IdParams): Promise<AdminProduct> {
    return this.products.get(params.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateProductBody): Promise<AdminProduct> {
    return this.products.create(user.id, body);
  }

  @Patch(':id')
  update(@Param() params: IdParams, @Body() body: UpdateProductBody): Promise<AdminProduct> {
    return this.products.update(params.id, body);
  }

  @Post(':id/status')
  @HttpCode(200)
  setStatus(@Param() params: IdParams, @Body() body: ProductStatusBody): Promise<AdminProduct> {
    return this.products.setStatus(params.id, body.status);
  }
}
