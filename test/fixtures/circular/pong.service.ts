import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PingService } from './ping.service';
import type { WrapperType } from './wrapper-type';

@Injectable()
export class PongService {
  constructor(
    @Inject(forwardRef(() => PingService)) private readonly ping: WrapperType<PingService>,
  ) {}

  name(): string {
    return 'pong';
  }

  partnerName(): string {
    return this.ping.name();
  }
}
