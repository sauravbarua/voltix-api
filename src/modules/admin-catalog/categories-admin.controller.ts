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
import type { AdminCategory } from './admin-catalog.types';
import { CategoriesAdminService } from './categories-admin.service';
import { CreateCategoryBody, UpdateCategoryBody } from './category.body';
import { IdParams } from './ids.params';
import { imageUpload, parseData, readImage, type UploadedImage } from './image-upload';

const imageData = z.object({}).strict();

@Roles('ADMIN')
@Controller('admin/categories')
export class CategoriesAdminController {
  constructor(private readonly categories: CategoriesAdminService) {}

  @Get()
  list(): Promise<AdminCategory[]> {
    return this.categories.list();
  }

  @Post()
  create(@Body() body: CreateCategoryBody): Promise<AdminCategory> {
    return this.categories.create(body);
  }

  @Patch(':id')
  update(@Param() params: IdParams, @Body() body: UpdateCategoryBody): Promise<AdminCategory> {
    return this.categories.update(params.id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param() params: IdParams): Promise<void> {
    return this.categories.remove(params.id);
  }

  @Put(':id/image')
  @UseInterceptors(imageUpload())
  setImage(
    @Param() params: IdParams,
    @UploadedFile() file: UploadedImage | undefined,
    @Body('data') data: unknown,
  ): Promise<AdminCategory> {
    parseData(imageData, data ?? '{}');
    return this.categories.setImage(params.id, readImage(file));
  }

  @Delete(':id/image')
  removeImage(@Param() params: IdParams): Promise<AdminCategory> {
    return this.categories.removeImage(params.id);
  }
}
