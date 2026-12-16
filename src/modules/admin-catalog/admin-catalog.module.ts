import { Module } from '@nestjs/common';
import { AssetsModule } from '../../infrastructure/assets/assets.module';
import { InventoryModule } from '../inventory/inventory.module';
import { AdminProductReader } from './admin-product.reader';
import { AttributesAdminController } from './attributes-admin.controller';
import { AttributesAdminService } from './attributes-admin.service';
import { BrandsAdminController } from './brands-admin.controller';
import { BrandsAdminService } from './brands-admin.service';
import { CategoriesAdminController } from './categories-admin.controller';
import { CategoriesAdminService } from './categories-admin.service';
import { InventoryAdminController } from './inventory-admin.controller';
import { InventoryAdminService } from './inventory-admin.service';
import { ProductImagesAdminController } from './product-images-admin.controller';
import { ProductImagesAdminService } from './product-images-admin.service';
import { ProductsAdminController } from './products-admin.controller';
import { ProductsAdminService } from './products-admin.service';
import { VariantsAdminController } from './variants-admin.controller';
import { VariantsAdminService } from './variants-admin.service';

@Module({
  imports: [AssetsModule, InventoryModule],
  controllers: [
    BrandsAdminController,
    CategoriesAdminController,
    AttributesAdminController,
    ProductsAdminController,
    VariantsAdminController,
    ProductImagesAdminController,
    InventoryAdminController,
  ],
  providers: [
    AdminProductReader,
    BrandsAdminService,
    CategoriesAdminService,
    AttributesAdminService,
    ProductsAdminService,
    VariantsAdminService,
    ProductImagesAdminService,
    InventoryAdminService,
  ],
})
export class AdminCatalogModule {}
