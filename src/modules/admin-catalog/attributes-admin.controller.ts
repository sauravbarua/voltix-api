import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AdminAttribute } from './admin-catalog.types';
import { AttributesAdminService } from './attributes-admin.service';
import { CreateAttributeBody, UpdateAttributeBody } from './attribute.body';
import { IdParams } from './ids.params';

@Roles('ADMIN')
@Controller('admin')
export class AttributesAdminController {
  constructor(private readonly attributes: AttributesAdminService) {}

  @Get('categories/:id/attributes')
  list(@Param() params: IdParams): Promise<AdminAttribute[]> {
    return this.attributes.list(params.id);
  }

  @Post('categories/:id/attributes')
  create(@Param() params: IdParams, @Body() body: CreateAttributeBody): Promise<AdminAttribute> {
    return this.attributes.create(params.id, body);
  }

  @Patch('attributes/:id')
  update(@Param() params: IdParams, @Body() body: UpdateAttributeBody): Promise<AdminAttribute> {
    return this.attributes.update(params.id, body);
  }

  @Delete('attributes/:id')
  @HttpCode(204)
  remove(@Param() params: IdParams): Promise<void> {
    return this.attributes.remove(params.id);
  }
}
