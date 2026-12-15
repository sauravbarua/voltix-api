import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Address } from './address.types';
import { AddressParams } from './address.params';
import { AddressesService } from './addresses.service';
import { CreateAddressBody } from './create-address.body';
import { UpdateAddressBody } from './update-address.body';

// Only the logged-in user's own book: the user id always comes from the token, never from the request.
@Controller('me/addresses')
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser): Promise<{ items: Address[] }> {
    return { items: await this.addresses.list(user.id) };
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateAddressBody): Promise<Address> {
    return this.addresses.create(user.id, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param() params: AddressParams,
    @Body() body: UpdateAddressBody,
  ): Promise<Address> {
    return this.addresses.update(user.id, params.id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param() params: AddressParams): Promise<void> {
    await this.addresses.remove(user.id, params.id);
  }
}
