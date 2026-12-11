import { forwardRef, Module } from '@nestjs/common';
import { PingService } from './ping.service';
import { PongModule } from './pong.module';

@Module({
  imports: [forwardRef(() => PongModule)],
  providers: [PingService],
  exports: [PingService],
})
export class PingModule {}
