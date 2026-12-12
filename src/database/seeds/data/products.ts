import { computerProducts } from './computer.products';
import { gamingHomeProducts } from './gaming-home.products';
import { mobileProducts } from './mobile.products';
import { screenAudioProducts } from './screen-audio.products';
import type { SeedProduct } from './seed.types';

export const seedProducts: SeedProduct[] = [
  ...mobileProducts,
  ...computerProducts,
  ...screenAudioProducts,
  ...gamingHomeProducts,
];
