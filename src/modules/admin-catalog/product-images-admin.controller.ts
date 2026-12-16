import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AdminImage } from './admin-catalog.types';
import { IdParams } from './ids.params';
import { imageUpload, parseData, readImage, type UploadedImage } from './image-upload';
import { productImageDataSchema } from './product.body';
import { ProductImagesAdminService } from './product-images-admin.service';

@Roles('ADMIN')
@Controller('admin')
export class ProductImagesAdminController {
  constructor(private readonly images: ProductImagesAdminService) {}

  /** `multipart/form-data`: `image` (File) and `data` (Text, JSON: alt, position, variantId). */
  @Post('products/:id/images')
  @UseInterceptors(imageUpload())
  add(
    @Param() params: IdParams,
    @UploadedFile() file: UploadedImage | undefined,
    @Body('data') data: unknown,
  ): Promise<AdminImage> {
    const parsed = parseData(productImageDataSchema, data);
    return this.images.add(params.id, readImage(file), parsed);
  }

  @Delete('images/:id')
  @HttpCode(204)
  remove(@Param() params: IdParams): Promise<void> {
    return this.images.remove(params.id);
  }
}
