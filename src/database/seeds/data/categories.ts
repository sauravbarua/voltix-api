import type { SeedCategory } from './seed.types';

const category = (name: string, slug: string, children: [string, string][] = []): SeedCategory => ({
  name,
  slug,
  children: children.map(([childName, childSlug]) => ({ name: childName, slug: childSlug })),
});

export const seedCategories: SeedCategory[] = [
  category('Smartphones', 'smartphones', [
    ['iPhone', 'iphone'],
    ['Smartphones Android', 'smartphones-android'],
  ]),
  category('Ordinateurs portables', 'ordinateurs-portables', [
    ['MacBook', 'macbook'],
    ['PC portables', 'pc-portables'],
    ['PC portables gamer', 'pc-portables-gamer'],
  ]),
  category('Tablettes', 'tablettes', [
    ['iPad', 'ipad'],
    ['Tablettes Android et Windows', 'tablettes-android-windows'],
  ]),
  category('Téléviseurs et écrans', 'televiseurs-et-ecrans', [
    ['TV OLED', 'tv-oled'],
    ['TV QLED et LED', 'tv-qled-led'],
    ['Écrans PC', 'ecrans-pc'],
  ]),
  category('Audio', 'audio', [
    ['Écouteurs sans fil', 'ecouteurs-sans-fil'],
    ['Casques audio', 'casques-audio'],
    ['Enceintes et barres de son', 'enceintes'],
  ]),
  category('Gaming', 'gaming', [
    ['Consoles', 'consoles'],
    ['Manettes', 'manettes'],
  ]),
  category('Maison connectée', 'maison-connectee', [
    ['Enceintes connectées', 'enceintes-connectees'],
    ['Box multimédia', 'box-multimedia'],
  ]),
  category('Accessoires', 'accessoires', [
    ['Souris', 'souris'],
    ['Claviers', 'claviers'],
    ['Chargeurs', 'chargeurs'],
  ]),
];
