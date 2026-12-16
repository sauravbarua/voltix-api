import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AdminBrand } from './admin-catalog.types';
import { BrandsAdminService } from './brands-admin.service';
import { CreateBrandBody, UpdateBrandBody } from './brand.body';
import { IdParams } from './ids.params';
import { imageUpload, parseData, readImage, type UploadedImage } from './image-upload';

// A logo has nothing to describe: `data` is there for the same shape as the other uploads.
const logoData = z.object({}).strict();

@Roles('ADMIN')
@Controller('admin/brands')
export class BrandsAdminController {
  constructor(private readonly brands: BrandsAdminService) {}

  @Get()
  list(): Promise<AdminBrand[]> {
    return this.brands.list();
  }

  @Post()
  create(@Body() body: CreateBrandBody): Promise<AdminBrand> {
    return this.brands.create(body);
  }

  @Patch(':id')
  update(@Param() params: IdParams, @Body() body: UpdateBrandBody): Promise<AdminBrand> {
    return this.brands.update(params.id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param() params: IdParams): Promise<void> {
    return this.brands.remove(params.id);
  }

  @Put(':id/logo')
  @UseInterceptors(imageUpload())
  setLogo(
    @Param() params: IdParams,
    @UploadedFile() file: UploadedImage | undefined,
    @Body('data') data: unknown,
  ): Promise<AdminBrand> {
    parseData(logoData, data ?? '{}');
    return this.brands.setLogo(params.id, readImage(file));
  }

  @Delete(':id/logo')
  removeLogo(@Param() params: IdParams): Promise<AdminBrand> {
    return this.brands.removeLogo(params.id);
  }
}
