import { Controller, Get } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: AuthUser): { user: AuthUser } {
    return { user };
  }
}
