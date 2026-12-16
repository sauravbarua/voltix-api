import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { StatsQuery } from './stats.query';
import { StatsService } from './stats.service';
import type { AdminStats } from './stats.types';

@Roles('ADMIN')
@Controller('admin/stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get()
  get(@Query() query: StatsQuery): Promise<AdminStats> {
    return this.stats.get(query);
  }
}
