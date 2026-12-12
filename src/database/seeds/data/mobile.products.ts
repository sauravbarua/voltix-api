import { type SeedProduct, variant as v } from './seed.types';

const iphone = (
  name: string,
  summary: string,
  screen_size: number,
  processor: string,
  variants: SeedProduct['variants'],
): SeedProduct => ({
  brand: 'Apple',
  category: 'iphone',
  name,
  summary,
  specs: { screen_size, processor, has_5g: true },
  variants,
});

const android = (
  brand: string,
  name: string,
  summary: string,
  [screen_size, ram, battery]: [number, number, number],
  variants: SeedProduct['variants'],
): SeedProduct => ({
  brand,
  category: 'smartphones-android',
  name,
  summary,
  specs: { screen_size, ram, battery, has_5g: true },
  variants,
});

const tablet = (
  brand: string,
  category: string,
  name: string,
  summary: string,
  screen_size: number,
  processor: string,
  variants: SeedProduct['variants'],
): SeedProduct => ({
  brand,
  category,
  name,
  summary,
  specs: { screen_size, processor },
  variants,
});

export const mobileProducts: SeedProduct[] = [
  iphone('iPhone 17 Pro Max', 'Le plus grand iPhone Pro, pensé pour la photo.', 6.9, 'A19 Pro', [
    v(147900, 12, { color: 'Orange', storage: 256 }),
    v(147900, 4, { color: 'Argent', storage: 256 }),
    v(172900, 6, { color: 'Bleu', storage: 512 }),
  ]),
  iphone('iPhone 17 Pro', 'Format compact et performances haut de gamme.', 6.3, 'A19 Pro', [
    v(132900, 15, { color: 'Argent', storage: 256 }),
    v(132900, 8, { color: 'Orange', storage: 256 }),
    v(157900, 0, { color: 'Bleu', storage: 512 }),
  ]),
  iphone('iPhone Air', 'Un iPhone très fin et léger.', 6.5, 'A19 Pro', [
    v(122900, 9, { color: 'Noir', storage: 256 }),
    v(122900, 3, { color: 'Bleu ciel', storage: 256 }),
  ]),
  iphone('iPhone 17', 'Écran fluide et double appareil photo.', 6.3, 'A19', [
    v(96900, 25, { color: 'Noir', storage: 256 }),
    v(96900, 18, { color: 'Violet', storage: 256 }),
    v(121900, 7, { color: 'Vert', storage: 512 }),
  ]),
  iphone('iPhone 16e', "L'essentiel de l'iPhone à prix plus doux.", 6.1, 'A18', [
    v(66900, 20, { color: 'Noir', storage: 128 }, 71900),
    v(66900, 2, { color: 'Blanc', storage: 128 }, 71900),
  ]),

  android(
    'Samsung',
    'Galaxy S25 Ultra',
    'Grand écran et stylet S Pen intégré.',
    [6.9, 12, 5000],
    [
      v(126900, 10, { color: 'Noir', storage: 256 }, 146900),
      v(126900, 5, { color: 'Gris', storage: 256 }, 146900),
      v(138900, 3, { color: 'Argent', storage: 512 }, 158900),
    ],
  ),
  android(
    'Samsung',
    'Galaxy S25',
    'Un smartphone compact et puissant.',
    [6.2, 12, 4000],
    [
      v(79900, 22, { color: 'Bleu', storage: 128 }, 89900),
      v(85900, 14, { color: 'Argent', storage: 256 }, 95900),
    ],
  ),
  android(
    'Samsung',
    'Galaxy A56 5G',
    'Milieu de gamme avec grande autonomie.',
    [6.7, 8, 5000],
    [
      v(39900, 40, { color: 'Gris', storage: 128 }, 47900),
      v(44900, 17, { color: 'Rose', storage: 256 }),
    ],
  ),
  android(
    'Samsung',
    'Galaxy A36 5G',
    'Un grand écran à prix accessible.',
    [6.7, 6, 5000],
    [
      v(29900, 33, { color: 'Noir', storage: 128 }, 37900),
      v(29900, 1, { color: 'Violet', storage: 128 }, 37900),
    ],
  ),
  android(
    'Samsung',
    'Galaxy Z Flip7',
    'Le smartphone pliant au format poche.',
    [6.9, 12, 4300],
    [v(119900, 8, { color: 'Noir', storage: 256 }), v(131900, 4, { color: 'Bleu', storage: 512 })],
  ),
  android(
    'Samsung',
    'Galaxy Z Fold7',
    'Un grand écran qui se déplie.',
    [8, 12, 4400],
    [
      v(209900, 5, { color: 'Noir', storage: 256 }),
      v(221900, 0, { color: 'Argent', storage: 512 }),
    ],
  ),
  android(
    'ASUS',
    'ROG Phone 9',
    'Smartphone conçu pour le jeu mobile.',
    [6.78, 12, 5800],
    [v(99900, 6, { color: 'Noir', storage: 256 })],
  ),
  android(
    'ASUS',
    'Zenfone 12 Ultra',
    'Grand écran et photo stabilisée.',
    [6.78, 12, 5500],
    [v(89900, 0, { color: 'Noir', storage: 256 }), v(89900, 0, { color: 'Vert', storage: 256 })],
  ),

  tablet('Apple', 'ipad', 'iPad Pro 11 pouces M5', 'La tablette Apple la plus avancée.', 11, 'M5', [
    v(111900, 9, { color: 'Noir', storage: 256 }),
    v(136900, 4, { color: 'Argent', storage: 512 }),
  ]),
  tablet('Apple', 'ipad', 'iPad Air 11 pouces M3', 'Léger et polyvalent.', 11, 'M3', [
    v(64900, 20, { color: 'Bleu', storage: 128 }, 71900),
    v(76900, 11, { color: 'Gris', storage: 256 }),
  ]),
  tablet('Apple', 'ipad', 'iPad 11 pouces A16', 'La tablette du quotidien.', 11, 'A16', [
    v(39900, 35, { color: 'Argent', storage: 128 }),
    v(52900, 12, { color: 'Rose', storage: 256 }),
  ]),
  tablet(
    'Apple',
    'ipad',
    'iPad mini A17 Pro',
    'Une tablette qui tient dans une main.',
    8.3,
    'A17 Pro',
    [v(60900, 5, { color: 'Violet', storage: 128 })],
  ),
  tablet(
    'Samsung',
    'tablettes-android-windows',
    'Galaxy Tab S10 Ultra',
    'Très grand écran pour créer.',
    14.6,
    'Dimensity 9300+',
    [v(113900, 4, { color: 'Gris', storage: 256 }, 134900)],
  ),
  tablet(
    'Samsung',
    'tablettes-android-windows',
    'Galaxy Tab S10 FE',
    'Études et divertissement avec stylet.',
    10.9,
    'Exynos 1580',
    [
      v(49900, 16, { color: 'Gris', storage: 128 }, 57900),
      v(57900, 8, { color: 'Bleu', storage: 256 }),
    ],
  ),
  tablet(
    'Microsoft',
    'tablettes-android-windows',
    'Surface Pro 13 pouces',
    'Une tablette Windows qui remplace le portable.',
    13,
    'Snapdragon X Elite',
    [
      v(154900, 6, { color: 'Argent', storage: 512 }),
      v(154900, 2, { color: 'Noir', storage: 512 }),
    ],
  ),
  tablet(
    'Lenovo',
    'tablettes-android-windows',
    'Lenovo Tab P12',
    'Grand écran à prix contenu.',
    12.7,
    'Dimensity 7050',
    [v(32900, 14, { color: 'Gris', storage: 128 }, 39900)],
  ),
];
