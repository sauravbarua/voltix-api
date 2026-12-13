import { Body, Controller, Get, Patch } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AppError } from '../../common/errors/app-error';
import { toAuthUser } from './to-auth-user';
import { UpdateMeBody } from './update-me.body';
import { UsersService } from './users.service';

@Controller('me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUser() user: AuthUser): { user: AuthUser } {
    return { user };
  }

  @Patch()
  async update(
    @CurrentUser() user: AuthUser,
    @Body() body: UpdateMeBody,
  ): Promise<{ user: AuthUser }> {
    const row = await this.users.updateProfile(user.id, body);
    if (!row) throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
    return { user: toAuthUser(row) };
  }
}
