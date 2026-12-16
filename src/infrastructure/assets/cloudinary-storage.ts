import { Injectable, Logger } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';
import { AssetStorage } from './asset-storage';
import { configureCloudinary, destroyImage, uploadImage } from './cloudinary-upload';

@Injectable()
export class CloudinaryStorage extends AssetStorage {
  private readonly logger = new Logger(CloudinaryStorage.name);

  constructor(config: AppConfig) {
    super();
    configureCloudinary({
      cloudName: config.cloudinaryCloudName,
      apiKey: config.cloudinaryApiKey,
      apiSecret: config.cloudinaryApiSecret,
    });
  }

  async upload(image: Buffer, publicId: string): Promise<void> {
    try {
      await uploadImage(image, publicId);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : `Upload of ${publicId} failed`);
      throw new AppError('SERVICE_UNAVAILABLE', 502, 'The image could not be stored');
    }
  }

  remove(publicId: string): Promise<void> {
    return destroyImage(publicId);
  }
}
