import { Body, Controller, Param, Patch, Post } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AdminProduct } from './admin-catalog.types';
import { IdParams } from './ids.params';
import { CreateVariantBody, UpdateVariantBody } from './product.body';
import { VariantsAdminService } from './variants-admin.service';

/** Both answer with the whole product, so the page that edits it refreshes in one call. */
@Roles('ADMIN')
@Controller('admin')
export class VariantsAdminController {
  constructor(private readonly variants: VariantsAdminService) {}

  @Post('products/:id/variants')
  add(
    @CurrentUser() user: AuthUser,
    @Param() params: IdParams,
    @Body() body: CreateVariantBody,
  ): Promise<AdminProduct> {
    return this.variants.add(user.id, params.id, body);
  }

  @Patch('variants/:id')
  update(@Param() params: IdParams, @Body() body: UpdateVariantBody): Promise<AdminProduct> {
    return this.variants.update(params.id, body);
  }
}
