export const ASSET_JOBS = { remove: 'remove' } as const;

export interface RemoveAssetJob {
  publicId: string;
}
