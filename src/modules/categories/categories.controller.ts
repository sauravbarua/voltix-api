import { Public } from '../../common/decorators/public.decorator';
import { Controller, Get, Param, UseInterceptors } from '@nestjs/common';
import { PublicCacheInterceptor } from '../../common/interceptors/public-cache.interceptor';
import type { CategoryDetail, CategoryTreeNode } from '../catalog/catalog.types';
import { CategoriesService } from './categories.service';

@Public()
@Controller('categories')
@UseInterceptors(PublicCacheInterceptor)
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  // Declared before ':slug', otherwise "tree" would be read as a slug.
  @Get('tree')
  async tree(): Promise<{ items: CategoryTreeNode[] }> {
    return { items: await this.categories.tree() };
  }

  @Get(':slug')
  detail(@Param('slug') slug: string): Promise<CategoryDetail> {
    return this.categories.detail(slug);
  }
}
