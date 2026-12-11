import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PongService } from './pong.service';
import type { WrapperType } from './wrapper-type';

@Injectable()
export class PingService {
  constructor(
    @Inject(forwardRef(() => PongService)) private readonly pong: WrapperType<PongService>,
  ) {}

  name(): string {
    return 'ping';
  }

  partnerName(): string {
    return this.pong.name();
  }
}
