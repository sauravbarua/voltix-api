/** Where the images live. The API depends on this, and only the Cloudinary adapter knows Cloudinary. */
export abstract class AssetStorage {
  /** Stores the image under this public id, replacing what was there. */
  abstract upload(image: Buffer, publicId: string): Promise<void>;
  /** Removes the image. An image that is already gone is not an error. */
  abstract remove(publicId: string): Promise<void>;
}
