import type { SeedAttribute } from './seed.types';
import { swatches } from './swatches';

const color: SeedAttribute = {
  key: 'color',
  label: 'Couleur',
  type: 'ENUM',
  scope: 'VARIANT',
  group: 'Design',
  values: Object.keys(swatches),
};
const storage: SeedAttribute = {
  key: 'storage',
  label: 'Stockage',
  type: 'NUMBER',
  unit: 'Go',
  scope: 'VARIANT',
  group: 'Mémoire',
  highlight: true,
};
const ramAxis: SeedAttribute = {
  key: 'ram',
  label: 'Mémoire vive',
  type: 'NUMBER',
  unit: 'Go',
  scope: 'VARIANT',
  group: 'Mémoire',
  highlight: true,
};
const ram: SeedAttribute = { ...ramAxis, scope: 'PRODUCT', highlight: false };
const screenSize: SeedAttribute = {
  key: 'screen_size',
  label: "Taille d'écran",
  type: 'NUMBER',
  unit: 'pouces',
  scope: 'PRODUCT',
  group: 'Écran',
  highlight: true,
};
const processor: SeedAttribute = {
  key: 'processor',
  label: 'Processeur',
  type: 'TEXT',
  scope: 'PRODUCT',
  group: 'Performances',
};
const has5g: SeedAttribute = {
  key: 'has_5g',
  label: '5G',
  type: 'BOOLEAN',
  scope: 'PRODUCT',
  group: 'Réseau',
};
const battery: SeedAttribute = {
  key: 'battery',
  label: 'Batterie',
  type: 'NUMBER',
  unit: 'mAh',
  scope: 'PRODUCT',
  group: 'Autonomie',
  highlight: true,
};
const panel: SeedAttribute = {
  key: 'panel',
  label: "Technologie d'écran",
  type: 'ENUM',
  scope: 'PRODUCT',
  group: 'Écran',
  values: ['OLED', 'QLED', 'Mini LED', 'LED'],
  highlight: true,
};
const resolution: SeedAttribute = {
  key: 'resolution',
  label: 'Résolution',
  type: 'ENUM',
  scope: 'PRODUCT',
  group: 'Écran',
  values: ['Full HD', 'WQHD', '4K'],
  highlight: true,
};
const refreshRate: SeedAttribute = {
  key: 'refresh_rate',
  label: 'Fréquence',
  type: 'NUMBER',
  unit: 'Hz',
  scope: 'PRODUCT',
  group: 'Écran',
};
const noiseCancelling: SeedAttribute = {
  key: 'noise_cancelling',
  label: 'Réduction de bruit active',
  type: 'BOOLEAN',
  scope: 'PRODUCT',
  group: 'Audio',
  highlight: true,
};
const connectivity: SeedAttribute = {
  key: 'connectivity',
  label: 'Connectivité',
  type: 'ENUM',
  scope: 'PRODUCT',
  group: 'Connectivité',
  values: ['Bluetooth', 'Sans fil 2,4 GHz et Bluetooth', 'Filaire'],
  highlight: true,
};
const power: SeedAttribute = {
  key: 'power',
  label: 'Puissance',
  type: 'NUMBER',
  unit: 'W',
  scope: 'PRODUCT',
  group: 'Charge',
  highlight: true,
};

const laptop = [color, ramAxis, storage, screenSize, processor];
const tablet = [color, storage, screenSize, processor];
const monitor = [screenSize, panel, resolution, refreshRate];
const television = [{ ...screenSize, scope: 'VARIANT' as const }, panel, resolution, refreshRate];

export const seedAttributes: Record<string, SeedAttribute[]> = {
  iphone: [color, storage, screenSize, processor, has5g],
  'smartphones-android': [color, storage, screenSize, ram, battery, has5g],
  macbook: laptop,
  'pc-portables': laptop,
  'pc-portables-gamer': laptop,
  ipad: tablet,
  'tablettes-android-windows': tablet,
  'tv-oled': television,
  'tv-qled-led': television,
  'ecrans-pc': monitor,
  'ecouteurs-sans-fil': [color, noiseCancelling],
  'casques-audio': [color, noiseCancelling, connectivity],
  enceintes: [color],
  consoles: [color, storage],
  manettes: [color, connectivity],
  'enceintes-connectees': [color],
  'box-multimedia': [storage],
  souris: [color, connectivity],
  claviers: [color, connectivity],
  chargeurs: [power],
};
