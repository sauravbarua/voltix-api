import { Module } from '@nestjs/common';
import { QueuesModule } from '../queues/queues.module';
import { AssetStorage } from './asset-storage';
import { AssetsQueue } from './assets.queue';
import { CloudinaryStorage } from './cloudinary-storage';

@Module({
  imports: [QueuesModule],
  providers: [{ provide: AssetStorage, useClass: CloudinaryStorage }, AssetsQueue],
  exports: [AssetStorage, AssetsQueue],
})
export class AssetsModule {}
