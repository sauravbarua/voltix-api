import { v2 as cloudinary } from 'cloudinary';

/** The two calls the project makes to Cloudinary, without Nest: the seed script uses them too. */
export function configureCloudinary(credentials: {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}): void {
  cloudinary.config({
    cloud_name: credentials.cloudName,
    api_key: credentials.apiKey,
    api_secret: credentials.apiSecret,
    secure: true,
  });
}

export function uploadImage(image: Buffer, publicId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      // The public id is stable, so a second upload replaces the first and the CDN forgets the old one.
      { public_id: publicId, overwrite: true, invalidate: true, resource_type: 'image' },
      (error, result) => {
        if (error || !result)
          reject(
            new Error(`Cloudinary upload of ${publicId} failed: ${error?.name ?? 'no result'}`),
          );
        else resolve();
      },
    );
    stream.end(image);
  });
}

/** An image that is already gone counts as removed. */
export async function destroyImage(publicId: string): Promise<void> {
  const { result } = (await cloudinary.uploader.destroy(publicId, {
    resource_type: 'image',
    invalidate: true,
  })) as {
    result: string;
  };
  if (result !== 'ok' && result !== 'not found')
    throw new Error(`Cloudinary refused to remove ${publicId}: ${result}`);
}
